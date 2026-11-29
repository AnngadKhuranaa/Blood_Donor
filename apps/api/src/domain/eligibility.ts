import { ELIGIBILITY } from '../config/rules.js';
import type { Sex } from '../generated/prisma/enums.js';

/**
 * Donor eligibility, SPEC.md section 7. Pure: no DB, `now` is injected so it's testable.
 *
 * Covers the donor's own state (age, weight, interval since last donation, availability).
 * Request-dependent rules (already ACCEPTED on another OPEN request, alert cooldown) belong
 * to matching, because they depend on other rows, not on the profile.
 *
 * All date math is by UTC calendar day: "eligible again on 14 Feb" means from 00:00 UTC that day.
 */

export type IneligibilityReason =
  | 'UNDER_MIN_AGE'
  | 'OVER_MAX_AGE'
  | 'UNDER_MIN_WEIGHT'
  | 'DONATION_INTERVAL'
  | 'UNAVAILABLE';

export interface EligibilityInput {
  dateOfBirth: Date;
  sex: Sex;
  weightKg: number;
  lastDonationAt: Date | null;
  isAvailable: boolean;
}

export interface EligibilityResult {
  eligible: boolean;
  /**
   * When every blocking reason clears with time alone (age, donation interval), the first day
   * the donor becomes eligible. Null if eligible now, or if any reason needs the donor to act
   * (weight, availability) or never clears (over max age).
   */
  eligibleAgainOn: Date | null;
  reasons: IneligibilityReason[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const addUtcYears = (d: Date, years: number) =>
  new Date(Date.UTC(d.getUTCFullYear() + years, d.getUTCMonth(), d.getUTCDate()));

/** Completed years of age on `on`. */
export function ageInYears(dateOfBirth: Date, on: Date): number {
  let age = on.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const hadBirthday =
    on.getUTCMonth() > dateOfBirth.getUTCMonth() ||
    (on.getUTCMonth() === dateOfBirth.getUTCMonth() && on.getUTCDate() >= dateOfBirth.getUTCDate());
  if (!hadBirthday) age -= 1;
  return age;
}

/** First day the donor may donate again after `lastDonationAt`. */
export function nextDonationDate(lastDonationAt: Date, sex: Sex): Date {
  const days = ELIGIBILITY.MIN_INTERVAL_DAYS[sex];
  return new Date(startOfUtcDay(lastDonationAt).getTime() + days * DAY_MS);
}

export function checkEligibility(donor: EligibilityInput, now: Date = new Date()): EligibilityResult {
  const reasons: IneligibilityReason[] = [];
  /** Dates at which time-based reasons clear. */
  const clearsOn: Date[] = [];
  let needsAction = false;

  const age = ageInYears(donor.dateOfBirth, now);
  if (age < ELIGIBILITY.MIN_AGE_YEARS) {
    reasons.push('UNDER_MIN_AGE');
    clearsOn.push(addUtcYears(donor.dateOfBirth, ELIGIBILITY.MIN_AGE_YEARS));
  } else if (age > ELIGIBILITY.MAX_AGE_YEARS) {
    reasons.push('OVER_MAX_AGE');
    needsAction = true; // never clears
  }

  if (donor.weightKg < ELIGIBILITY.MIN_WEIGHT_KG) {
    reasons.push('UNDER_MIN_WEIGHT');
    needsAction = true;
  }

  if (donor.lastDonationAt) {
    const next = nextDonationDate(donor.lastDonationAt, donor.sex);
    if (now < next) {
      reasons.push('DONATION_INTERVAL');
      clearsOn.push(next);
    }
  }

  if (!donor.isAvailable) {
    reasons.push('UNAVAILABLE');
    needsAction = true;
  }

  const eligibleAgainOn =
    reasons.length > 0 && !needsAction
      ? new Date(Math.max(...clearsOn.map((d) => d.getTime())))
      : null;

  return { eligible: reasons.length === 0, eligibleAgainOn, reasons };
}
