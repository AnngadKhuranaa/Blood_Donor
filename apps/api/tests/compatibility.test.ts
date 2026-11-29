import { describe, expect, it } from 'vitest';
import { BLOOD_GROUPS, type BloodGroup } from '../src/config/rules.js';
import {
  canDonate,
  compatibleDonorGroups,
  fromDbBloodGroup,
  toDbBloodGroup,
} from '../src/domain/compatibility.js';

// Written out independently of rules.ts (SPEC.md section 7), so a typo in the config table fails here.
const EXPECTED: Record<BloodGroup, BloodGroup[]> = {
  'O-': ['O-'],
  'O+': ['O-', 'O+'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'],
};

describe('compatibleDonorGroups', () => {
  it.each(BLOOD_GROUPS)('recipient %s gets exactly the allowed donor groups', (recipient) => {
    expect([...compatibleDonorGroups(recipient)].sort()).toEqual([...EXPECTED[recipient]].sort());
  });
});

describe('canDonate (full 8x8 matrix)', () => {
  const pairs = BLOOD_GROUPS.flatMap((recipient) =>
    BLOOD_GROUPS.map((donor) => ({ donor, recipient, ok: EXPECTED[recipient].includes(donor) })),
  );

  it.each(pairs)('$donor -> $recipient: $ok', ({ donor, recipient, ok }) => {
    expect(canDonate(donor, recipient)).toBe(ok);
  });

  it('O- is the universal red-cell donor', () => {
    for (const recipient of BLOOD_GROUPS) expect(canDonate('O-', recipient)).toBe(true);
  });

  it('AB+ is the universal recipient but can only give to AB+', () => {
    for (const donor of BLOOD_GROUPS) expect(canDonate(donor, 'AB+')).toBe(true);
    expect(BLOOD_GROUPS.filter((r) => canDonate('AB+', r))).toEqual(['AB+']);
  });

  it('Rh-negative recipients never get Rh-positive blood', () => {
    for (const recipient of BLOOD_GROUPS.filter((g) => g.endsWith('-'))) {
      expect(compatibleDonorGroups(recipient).some((d) => d.endsWith('+'))).toBe(false);
    }
  });
});

describe('label <-> DB enum mapping', () => {
  it('round-trips every group', () => {
    for (const g of BLOOD_GROUPS) expect(fromDbBloodGroup(toDbBloodGroup(g))).toBe(g);
  });

  it('maps to the Prisma enum identifiers', () => {
    expect(toDbBloodGroup('O-')).toBe('O_NEG');
    expect(toDbBloodGroup('AB+')).toBe('AB_POS');
  });
});
