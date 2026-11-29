import { describe, expect, it } from 'vitest';
import {
  ageInYears,
  checkEligibility,
  lastDonationCutoff,
  latestDobForAge,
  nextDonationDate,
  type EligibilityInput,
} from '../src/domain/eligibility.js';

const NOW = new Date('2026-06-15T10:00:00Z');
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const daysBefore = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);

const base: EligibilityInput = {
  dateOfBirth: d('1996-01-10'), // 30
  sex: 'MALE',
  weightKg: 60,
  lastDonationAt: null,
  isAvailable: true,
};

const check = (over: Partial<EligibilityInput>) => checkEligibility({ ...base, ...over }, NOW);

describe('checkEligibility', () => {
  it('eligible donor: no reasons, no date', () => {
    expect(check({})).toEqual({ eligible: true, eligibleAgainOn: null, reasons: [] });
  });

  describe('age (18–65 inclusive)', () => {
    it('17-year-old is ineligible until their 18th birthday', () => {
      const r = check({ dateOfBirth: d('2008-09-01') });
      expect(r.eligible).toBe(false);
      expect(r.reasons).toEqual(['UNDER_MIN_AGE']);
      expect(r.eligibleAgainOn).toEqual(d('2026-09-01'));
    });

    it('turns 18 today -> eligible', () => {
      expect(check({ dateOfBirth: d('2008-06-15') }).eligible).toBe(true);
    });

    it('18th birthday tomorrow -> ineligible', () => {
      expect(check({ dateOfBirth: d('2008-06-16') }).reasons).toEqual(['UNDER_MIN_AGE']);
    });

    it('65 (day before 66th birthday) -> eligible', () => {
      expect(check({ dateOfBirth: d('1960-06-16') }).eligible).toBe(true);
    });

    it('66 -> ineligible permanently (no eligibleAgainOn)', () => {
      const r = check({ dateOfBirth: d('1960-06-15') });
      expect(r.reasons).toEqual(['OVER_MAX_AGE']);
      expect(r.eligibleAgainOn).toBeNull();
    });

    it('leap-day birthday: 18th birthday falls on 1 Mar in a non-leap year', () => {
      const r = checkEligibility({ ...base, dateOfBirth: d('2008-02-29') }, new Date('2026-02-28T12:00:00Z'));
      expect(r.reasons).toEqual(['UNDER_MIN_AGE']);
      expect(r.eligibleAgainOn).toEqual(d('2026-03-01'));
    });
  });

  describe('weight (>= 45 kg)', () => {
    it('exactly 45 kg -> eligible', () => {
      expect(check({ weightKg: 45 }).eligible).toBe(true);
    });

    it('44.9 kg -> ineligible, no date (needs donor action)', () => {
      const r = check({ weightKg: 44.9 });
      expect(r.reasons).toEqual(['UNDER_MIN_WEIGHT']);
      expect(r.eligibleAgainOn).toBeNull();
    });
  });

  describe('donation interval by sex', () => {
    it('male, 89 days ago -> ineligible until day 90', () => {
      const last = daysBefore(89);
      const r = check({ lastDonationAt: last });
      expect(r.reasons).toEqual(['DONATION_INTERVAL']);
      expect(r.eligibleAgainOn).toEqual(d('2026-06-16'));
    });

    it('male, 90 days ago -> eligible', () => {
      expect(check({ lastDonationAt: daysBefore(90) }).eligible).toBe(true);
    });

    it('female, 100 days ago -> ineligible (would be fine for a male)', () => {
      const r = check({ sex: 'FEMALE', lastDonationAt: daysBefore(100) });
      expect(r.reasons).toEqual(['DONATION_INTERVAL']);
      expect(r.eligibleAgainOn).toEqual(d('2026-07-05')); // 2026-03-07 + 120 days
    });

    it('female, 119 days ago -> ineligible; 120 days -> eligible', () => {
      expect(check({ sex: 'FEMALE', lastDonationAt: daysBefore(119) }).eligible).toBe(false);
      expect(check({ sex: 'FEMALE', lastDonationAt: daysBefore(120) }).eligible).toBe(true);
    });

    it('counts calendar days: a late-night donation 90 days ago still clears today', () => {
      // 2026-03-17 + 90 days = 2026-06-15 (today), even though fewer than 90×24h have passed.
      expect(check({ lastDonationAt: new Date('2026-03-17T23:30:00Z') }).eligible).toBe(true);
    });
  });

  describe('availability', () => {
    it('unavailable -> ineligible, no date', () => {
      const r = check({ isAvailable: false });
      expect(r.reasons).toEqual(['UNAVAILABLE']);
      expect(r.eligibleAgainOn).toBeNull();
    });
  });

  describe('multiple reasons', () => {
    it('reports every reason', () => {
      const r = check({ dateOfBirth: d('2010-01-01'), weightKg: 40, isAvailable: false });
      expect(r.reasons).toEqual(['UNDER_MIN_AGE', 'UNDER_MIN_WEIGHT', 'UNAVAILABLE']);
    });

    it('interval + unavailable -> no date (time alone will not make them eligible)', () => {
      const r = check({ lastDonationAt: daysBefore(10), isAvailable: false });
      expect(r.reasons).toEqual(['DONATION_INTERVAL', 'UNAVAILABLE']);
      expect(r.eligibleAgainOn).toBeNull();
    });

    it('under age + interval -> the later of the two dates', () => {
      const r = check({ dateOfBirth: d('2008-07-01'), lastDonationAt: daysBefore(10) });
      expect(r.reasons).toEqual(['UNDER_MIN_AGE', 'DONATION_INTERVAL']);
      // interval clears 2026-09-03 (2026-06-05 + 90d), after the 18th birthday on 2026-07-01
      expect(r.eligibleAgainOn).toEqual(d('2026-09-03'));
    });
  });
});

describe('ageInYears', () => {
  it('counts completed years', () => {
    expect(ageInYears(d('2000-06-15'), NOW)).toBe(26);
    expect(ageInYears(d('2000-06-16'), NOW)).toBe(25);
    expect(ageInYears(d('2000-12-31'), NOW)).toBe(25);
  });
});

/*
 * The matching SQL uses the cut-off helpers as plain comparisons. These tests prove the
 * cut-offs are exactly equivalent to the "obvious" definitions across awkward dates,
 * so the donor's home screen and the matcher can never disagree.
 */
describe('cut-offs agree with the direct definitions', () => {
  // Every day from 2027-12-25 to 2028-03-10 (crosses a year end and a leap day) as "today".
  const todays = Array.from({ length: 77 }, (_, i) => new Date(Date.UTC(2027, 11, 25 + i, 15, 30)));

  it('latestDobForAge: ageInYears(dob) >= N  <=>  dob <= cutoff', () => {
    for (const today of todays) {
      for (const age of [18, 66]) {
        const cutoff = latestDobForAge(age, today);
        // Check DOBs within ±3 days of the cutoff, including 29 Feb births.
        for (let offset = -3; offset <= 3; offset++) {
          const dob = new Date(cutoff.getTime() + offset * 86_400_000);
          expect(ageInYears(dob, today) >= age, `${dob.toISOString()} on ${today.toISOString()}`).toBe(
            dob <= cutoff,
          );
        }
      }
    }
  });

  it('lastDonationCutoff: now >= nextDonationDate(last)  <=>  last < cutoff', () => {
    for (const today of todays) {
      for (const sex of ['MALE', 'FEMALE'] as const) {
        const cutoff = lastDonationCutoff(sex, today);
        for (const deltaMs of [-86_400_000, -1, 0, 1, 3_600_000, 86_400_000]) {
          const last = new Date(cutoff.getTime() + deltaMs);
          expect(today >= nextDonationDate(last, sex)).toBe(last < cutoff);
        }
      }
    }
  });
});
