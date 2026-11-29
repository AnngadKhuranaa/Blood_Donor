import { MATCHING } from '../../config/rules.js';
import { COVERING_STATUSES } from '../../domain/responseStatus.js';
import type { Urgency } from '../../generated/prisma/enums.js';
import { prisma } from '../../lib/prisma.js';
import type { Jobs, MatchingJobData } from '../../queue/jobs.js';
import { requestEvents } from '../requests/requestEvents.js';
import { lockRequest, notifyNewDonors, type Candidate } from './matching.service.js';

/*
 * Radius expansion, SPEC.md section 7 "Matching" steps 4–5. Runs as "expand-radius" jobs:
 *
 *   initial  match at 5 km ............................. schedule expand(from 5)
 *   +10 min  covered? stop. else 10 km, new donors only . schedule expand(from 10)
 *   +10 min  ... 20 km ................................... schedule expand(from 20)
 *   +10 min  ... 35 km (max) ............................. schedule expand(from 35)
 *   +10 min  covered? stop. else at max -> needsEscalation = true, stop.
 *
 * CRITICAL requests use the shorter interval from config.
 */

const MINUTE_MS = 60_000;

export const expansionDelayMs = (urgency: Urgency) => MATCHING.EXPANSION_INTERVAL_MINUTES[urgency] * MINUTE_MS;

/** Next rung above `radiusKm`, or null at (or beyond) the top of the ladder. */
export function nextRadiusKm(radiusKm: number): number | null {
  return MATCHING.RADIUS_LADDER_KM.find((r) => r > radiusKm) ?? null;
}

export type StepResult =
  | { outcome: 'SKIPPED'; reason: 'NOT_FOUND' | 'NOT_OPEN' | 'COVERED' }
  | { outcome: 'ESCALATED'; radiusKm: number }
  | {
      outcome: 'MATCHED';
      radiusKm: number;
      /** Donors newly picked by this step. */
      notified: Candidate[];
      /** Every donor still NOTIFIED on the request; all get (idempotent) notify jobs. */
      pendingDonorIds: string[];
      nextCheckInMs: number;
    };

/**
 * Processes one "expand-radius" job. Everything that reads or changes the request happens in
 * one transaction holding the request row lock, so a concurrent accept/cancel can't interleave.
 * Jobs are enqueued only after commit; if that fails, the BullMQ retry re-runs this step,
 * which is safe because:
 *   - `fromRadiusKm` stops the radius being bumped twice,
 *   - matching never picks a donor twice for the same request,
 *   - notify jobs are enqueued for ALL donors still NOTIFIED, not just the new ones, so donors
 *     picked by a step whose enqueue failed are still covered by the retry. Repeats are free:
 *     notify jobIds are deterministic (BullMQ ignores duplicates) and the notify processor
 *     skips channels already logged as sent.
 */
export async function runMatchingStep(data: MatchingJobData, jobs: Jobs, now = new Date()): Promise<StepResult> {
  const { requestId } = data;

  const result = await prisma.$transaction(async (tx): Promise<StepResult> => {
    const req = await lockRequest(tx, requestId);
    if (!req) return { outcome: 'SKIPPED', reason: 'NOT_FOUND' };
    if (req.status !== 'OPEN') return { outcome: 'SKIPPED', reason: 'NOT_OPEN' };

    const covering = await tx.donorResponse.count({
      where: { requestId, status: { in: [...COVERING_STATUSES] } },
    });
    if (covering >= req.unitsNeeded) return { outcome: 'SKIPPED', reason: 'COVERED' };

    let radiusKm = req.currentRadiusKm;
    // Only expand if this job is the one scheduled for the current radius (not a retry of
    // a step that already expanded).
    if (data.kind === 'expand' && data.fromRadiusKm === req.currentRadiusKm) {
      const next = nextRadiusKm(req.currentRadiusKm);
      if (next === null) {
        await tx.bloodRequest.update({ where: { id: requestId }, data: { needsEscalation: true } });
        return { outcome: 'ESCALATED', radiusKm };
      }
      radiusKm = next;
      await tx.bloodRequest.update({ where: { id: requestId }, data: { currentRadiusKm: radiusKm } });
    }

    const notified = await notifyNewDonors(tx, requestId, req, radiusKm, now);
    const pending = await tx.donorResponse.findMany({
      where: { requestId, status: 'NOTIFIED' },
      select: { donorId: true },
    });
    return {
      outcome: 'MATCHED',
      radiusKm,
      notified,
      pendingDonorIds: pending.map((p) => p.donorId),
      nextCheckInMs: expansionDelayMs(req.urgency),
    };
  });

  if (result.outcome === 'MATCHED') {
    await jobs.notifyDonors(requestId, result.pendingDonorIds);
    // Always schedule the next check, even at max radius: that check is what escalates.
    await jobs.scheduleExpansion(requestId, result.radiusKm, result.nextCheckInMs);
    if (result.notified.length > 0) {
      requestEvents.emit('donors.alerted', { requestId, donorIds: result.notified.map((c) => c.donorId) });
    }
  }
  if (result.outcome !== 'SKIPPED') requestEvents.emit('request.changed', { requestId }); // counts / radius / escalation
  return result;
}
