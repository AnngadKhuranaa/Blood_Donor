import { BLOOD_GROUPS, COMPATIBLE_DONORS, type BloodGroup } from '../config/rules.js';
import type { BloodGroup as DbBloodGroup } from '../generated/prisma/enums.js';

/*
 * The API speaks clinical labels ("O-", "AB+"); the database stores enum identifiers
 * (O_NEG, AB_POS) because Postgres enum labels can't contain "+"/"-" cleanly in Prisma.
 * These two maps are the only place the conversion happens.
 */

const LABEL_TO_DB: Readonly<Record<BloodGroup, DbBloodGroup>> = {
  'O-': 'O_NEG',
  'O+': 'O_POS',
  'A-': 'A_NEG',
  'A+': 'A_POS',
  'B-': 'B_NEG',
  'B+': 'B_POS',
  'AB-': 'AB_NEG',
  'AB+': 'AB_POS',
};

const DB_TO_LABEL = Object.fromEntries(
  BLOOD_GROUPS.map((label) => [LABEL_TO_DB[label], label]),
) as Readonly<Record<DbBloodGroup, BloodGroup>>;

export const toDbBloodGroup = (label: BloodGroup): DbBloodGroup => LABEL_TO_DB[label];
export const fromDbBloodGroup = (value: DbBloodGroup): BloodGroup => DB_TO_LABEL[value];

/** Donor groups whose red cells a recipient of `recipient` can safely receive. */
export function compatibleDonorGroups(recipient: BloodGroup): readonly BloodGroup[] {
  return COMPATIBLE_DONORS[recipient];
}

export function canDonate(donor: BloodGroup, recipient: BloodGroup): boolean {
  return COMPATIBLE_DONORS[recipient].includes(donor);
}

/** Recipient groups a donor of `donor` can give red cells to (the inverse of compatibleDonorGroups). */
export function recipientGroupsFor(donor: BloodGroup): BloodGroup[] {
  return BLOOD_GROUPS.filter((recipient) => canDonate(donor, recipient));
}
