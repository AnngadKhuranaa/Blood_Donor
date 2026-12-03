import { logger } from '../lib/logger.js';
import { env, type Env } from './env.js';
import { ELIGIBILITY } from './rules.js';

/*
 * Rule overrides for local testing. Production always uses the values in rules.ts, so a stray
 * variable copied into a production config can't weaken a business rule.
 */

export function resolveAlertCooldownMinutes(e: Pick<Env, 'NODE_ENV' | 'ALERT_COOLDOWN_MINUTES'>): number {
  if (e.NODE_ENV === 'production' || e.ALERT_COOLDOWN_MINUTES === undefined) {
    return ELIGIBILITY.ALERT_COOLDOWN_MINUTES;
  }
  return e.ALERT_COOLDOWN_MINUTES;
}

/** Minimum time between two alerts to the same donor. */
export const alertCooldownMinutes = resolveAlertCooldownMinutes(env);

if (env.ALERT_COOLDOWN_MINUTES !== undefined) {
  if (env.NODE_ENV === 'production') {
    logger.warn('ALERT_COOLDOWN_MINUTES is ignored in production');
  } else if (alertCooldownMinutes !== ELIGIBILITY.ALERT_COOLDOWN_MINUTES) {
    logger.warn({ alertCooldownMinutes }, 'Dev override: donor alert cooldown shortened');
  }
}
