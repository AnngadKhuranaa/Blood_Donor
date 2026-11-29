/**
 * Demo seed, SPEC.md section 11.
 *
 *   npm run db:seed -w apps/api            # empty database only
 *   npm run db:seed -w apps/api -- --reset # wipe all app tables first
 *
 * Deterministic: a fixed-seed PRNG means every run creates the same donors, so demo scripts and
 * screenshots stay reproducible. Hospital names are fictional; coordinates are real-ish.
 * Everything is written in one transaction: a failed seed leaves the database untouched.
 */
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { BLOOD_GROUPS, type BloodGroup } from '../config/rules.js';
import { toDbBloodGroup } from '../domain/compatibility.js';
import { checkEligibility } from '../domain/eligibility.js';
import { Prisma } from '../generated/prisma/client.js';
import type { Sex, VerificationStatus } from '../generated/prisma/enums.js';
import { setHospitalLocation, type LatLng } from '../lib/geo.js';
import { prisma } from '../lib/prisma.js';

// ---------- config ----------

const SEED = 20261129;
const DONOR_COUNT = 150;
const DONOR_RADIUS_KM = 40;
const DEMO_PASSWORD = 'PulseDemo@123';
const DOMAIN = 'pulse.demo';

/**
 * Approximate red-cell ABO/Rh distribution for India (published surveys vary by region;
 * roughly B+ and O+ ~1/3 each, A+ ~1/5, Rh-negative ~5% in total).
 */
const GROUP_WEIGHTS: Record<BloodGroup, number> = {
  'O+': 32,
  'B+': 32,
  'A+': 22,
  'AB+': 8.5,
  'O-': 2,
  'B-': 1.8,
  'A-': 1.2,
  'AB-': 0.5,
};

/** Indian donor pools are strongly male-skewed. */
const MALE_SHARE = 0.68;

const HOSPITALS: { key: string; name: string; address: string; city: string; phone: string; status: VerificationStatus; at: LatLng }[] = [
  {
    key: 'ambala',
    name: 'Ambala City General Hospital',
    address: 'Jagadhri Road, Ambala City, Haryana 134003',
    city: 'Ambala',
    phone: '+91 171 255 0101',
    status: 'VERIFIED',
    at: { lat: 30.3782, lng: 76.7767 },
  },
  {
    key: 'cantt',
    name: 'Cantonment Civil Hospital',
    address: 'Mall Road, Ambala Cantt, Haryana 133001',
    city: 'Ambala Cantt',
    phone: '+91 171 264 0202',
    status: 'VERIFIED',
    at: { lat: 30.3398, lng: 76.8436 },
  },
  {
    key: 'chandigarh',
    name: 'Chandigarh City Hospital',
    address: 'Sector 16, Chandigarh 160015',
    city: 'Chandigarh',
    phone: '+91 172 270 0303',
    status: 'VERIFIED',
    at: { lat: 30.7525, lng: 76.7768 },
  },
  {
    key: 'panchkula',
    name: 'Shivalik Care Hospital',
    address: 'Sector 6, Panchkula, Haryana 134109',
    city: 'Panchkula',
    phone: '+91 172 256 0404',
    status: 'PENDING',
    at: { lat: 30.6942, lng: 76.8606 },
  },
];

/** Donors are scattered within DONOR_RADIUS_KM of one of these. */
const DONOR_CENTRES: LatLng[] = [
  { lat: 30.3782, lng: 76.7767 }, // Ambala
  { lat: 30.741, lng: 76.7821 }, // Chandigarh, Sector 17
];

/** Each donor's city = nearest of these towns. */
const TOWNS: { name: string; at: LatLng }[] = [
  { name: 'Ambala', at: { lat: 30.3782, lng: 76.7767 } },
  { name: 'Ambala Cantt', at: { lat: 30.3398, lng: 76.8436 } },
  { name: 'Chandigarh', at: { lat: 30.7333, lng: 76.7794 } },
  { name: 'Panchkula', at: { lat: 30.6942, lng: 76.8606 } },
  { name: 'Mohali', at: { lat: 30.7046, lng: 76.7179 } },
  { name: 'Zirakpur', at: { lat: 30.6425, lng: 76.8173 } },
  { name: 'Dera Bassi', at: { lat: 30.5872, lng: 76.8456 } },
  { name: 'Kharar', at: { lat: 30.7499, lng: 76.6411 } },
  { name: 'Rajpura', at: { lat: 30.4783, lng: 76.594 } },
  { name: 'Barwala', at: { lat: 30.5833, lng: 76.95 } },
  { name: 'Naraingarh', at: { lat: 30.4776, lng: 77.1286 } },
  { name: 'Shahabad', at: { lat: 30.1678, lng: 76.8697 } },
  { name: 'Kurukshetra', at: { lat: 29.9695, lng: 76.8783 } },
  { name: 'Yamunanagar', at: { lat: 30.129, lng: 77.2674 } },
  { name: 'Patiala', at: { lat: 30.34, lng: 76.3869 } },
];

const MALE_NAMES = ['Aarav', 'Arjun', 'Rohan', 'Vikram', 'Harpreet', 'Gurpreet', 'Amit', 'Rahul', 'Karan', 'Manish', 'Sandeep', 'Rajesh', 'Ankit', 'Deepak', 'Jaskaran', 'Mohit', 'Nikhil', 'Pankaj', 'Sahil', 'Varun', 'Yuvraj', 'Imran', 'Faizan', 'Joseph', 'Tarun'];
const FEMALE_NAMES = ['Priya', 'Simran', 'Neha', 'Pooja', 'Anjali', 'Harleen', 'Kavya', 'Ritika', 'Shreya', 'Manpreet', 'Divya', 'Nisha', 'Sonia', 'Tanvi', 'Isha', 'Jasleen', 'Meera', 'Ayesha', 'Sana', 'Riya', 'Komal', 'Preeti', 'Mary', 'Navneet', 'Ruchi'];
const SURNAMES = ['Sharma', 'Verma', 'Singh', 'Kaur', 'Gupta', 'Malhotra', 'Bansal', 'Garg', 'Sandhu', 'Gill', 'Saini', 'Chauhan', 'Arora', 'Kapoor', 'Mehta', 'Jindal', 'Dhillon', 'Rana', 'Khan', 'Thakur', 'Bhatia', 'Sethi', 'Mittal', 'Grewal', 'Yadav'];

// ---------- deterministic randomness ----------

/** mulberry32: tiny seeded PRNG, good enough for demo data. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = prng(SEED);
const between = (min: number, max: number) => min + rand() * (max - min);
const int = (min: number, max: number) => Math.floor(between(min, max + 1));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
const chance = (p: number) => rand() < p;

function weighted<K extends string>(weights: Record<K, number>): K {
  const entries = Object.entries(weights) as [K, number][];
  let r = rand() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) if ((r -= w) < 0) return k;
  return entries[entries.length - 1]![0];
}

/** Box–Muller normal sample. */
function normal(mean: number, sd: number) {
  const u = 1 - rand();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

const KM_PER_DEG_LAT = 110.85;
const kmPerDegLng = (lat: number) => 111.32 * Math.cos((lat * Math.PI) / 180);

/**
 * Distance from the centre ~ R·u^1.6: denser near the city, thinning out to R, like a real
 * population. (Uniform-in-disc would put ~85% of donors beyond 15 km, i.e. almost nobody inside
 * the first 5 km matching radius.) Gives roughly 27% within 5 km and 42% within 10 km.
 */
const CLUSTERING = 1.6;

function pointWithin(centre: LatLng, radiusKm: number): LatLng {
  const r = radiusKm * rand() ** CLUSTERING;
  const theta = 2 * Math.PI * rand();
  return {
    lat: centre.lat + (r * Math.sin(theta)) / KM_PER_DEG_LAT,
    lng: centre.lng + (r * Math.cos(theta)) / kmPerDegLng(centre.lat),
  };
}

/** Equirectangular approximation: plenty accurate at ~50 km. */
function distanceKm(a: LatLng, b: LatLng) {
  const dy = (a.lat - b.lat) * KM_PER_DEG_LAT;
  const dx = (a.lng - b.lng) * kmPerDegLng((a.lat + b.lat) / 2);
  return Math.hypot(dx, dy);
}

const nearest = <T extends { at: LatLng }>(xs: readonly T[], p: LatLng) =>
  xs.reduce((best, x) => (distanceKm(x.at, p) < distanceKm(best.at, p) ? x : best));

// ---------- donor generation ----------

const NOW = new Date();
const DAY_MS = 86_400_000;
const daysAgo = (d: number) => new Date(NOW.getTime() - d * DAY_MS);

interface SeedDonor {
  id: string;
  name: string;
  email: string;
  phone: string;
  group: BloodGroup;
  sex: Sex;
  dateOfBirth: Date;
  weightKg: number;
  city: string;
  at: LatLng;
  isAvailable: boolean;
  /** Oldest first; the last one is lastDonationAt. */
  donations: Date[];
}

const phone = () => `+91 9${int(100000000, 999999999)}`;

function dobForAge(age: number) {
  const d = new Date(Date.UTC(NOW.getUTCFullYear() - age, NOW.getUTCMonth(), NOW.getUTCDate()));
  return new Date(d.getTime() - int(0, 364) * DAY_MS); // somewhere in that year of age
}

function randomDonor(n: number, group: BloodGroup): SeedDonor {
  const sex: Sex = chance(MALE_SHARE) ? 'MALE' : 'FEMALE';
  const first = pick(sex === 'MALE' ? MALE_NAMES : FEMALE_NAMES);
  // Skewed towards 20s–30s, the bulk of voluntary donors; a few edge cases at both ends.
  const age = chance(0.02) ? 17 : chance(0.02) ? int(66, 68) : 18 + Math.floor(47 * rand() ** 1.6);
  const weightKg = Math.round(Math.min(120, Math.max(40, sex === 'MALE' ? normal(72, 11) : normal(59, 9))) * 10) / 10;
  const at = pointWithin(pick(DONOR_CENTRES), DONOR_RADIUS_KM);

  // ~35% never donated; others' last donation 5–540 days ago, plus up to 2 older ones.
  const donations: Date[] = [];
  if (age >= 18 && !chance(0.35)) {
    const gap = sex === 'MALE' ? 90 : 120;
    let d = int(5, 540);
    donations.unshift(daysAgo(d));
    for (let i = int(0, 2); i > 0; i--) {
      d += gap + int(10, 200);
      donations.unshift(daysAgo(d));
    }
  }

  return {
    id: randomUUID(),
    name: `${first} ${pick(SURNAMES)}`,
    email: `donor${String(n).padStart(3, '0')}@${DOMAIN}`,
    phone: phone(),
    group,
    sex,
    dateOfBirth: dobForAge(age),
    weightKg,
    city: nearest(TOWNS, at).name,
    at,
    isAvailable: chance(0.88),
    donations,
  };
}

function generateDonors(): SeedDonor[] {
  const donors: SeedDonor[] = [];

  // Two hand-made demo donors with predictable states.
  donors.push({
    id: randomUUID(),
    name: 'Aarav Sharma',
    email: `donor001@${DOMAIN}`,
    phone: '+91 98765 00001',
    group: 'O-',
    sex: 'MALE',
    dateOfBirth: dobForAge(29),
    weightKg: 74,
    city: 'Ambala',
    at: { lat: 30.3782 + 3 / KM_PER_DEG_LAT, lng: 76.7767 }, // 3 km north of Ambala City General
    isAvailable: true,
    donations: [daysAgo(200)], // eligible now
  });
  donors.push({
    id: randomUUID(),
    name: 'Simran Kaur',
    email: `donor002@${DOMAIN}`,
    phone: '+91 98765 00002',
    group: 'B+',
    sex: 'FEMALE',
    dateOfBirth: dobForAge(26),
    weightKg: 56,
    city: 'Chandigarh',
    at: { lat: 30.7525 - 2 / KM_PER_DEG_LAT, lng: 76.7768 }, // 2 km south of Chandigarh City Hospital
    isAvailable: true,
    donations: [daysAgo(40)], // shows "Eligible again on ..."
  });

  // Guarantee every group exists (rare negatives might otherwise not appear in 150 draws).
  for (const group of BLOOD_GROUPS) donors.push(randomDonor(donors.length + 1, group));
  while (donors.length < DONOR_COUNT) donors.push(randomDonor(donors.length + 1, weighted(GROUP_WEIGHTS)));
  return donors;
}

// ---------- write ----------

const FIXED_USERS = {
  admin: { name: 'Pulse Admin', email: `admin@${DOMAIN}` },
  family: [
    { name: 'Rakesh Gupta', email: `family1@${DOMAIN}` },
    { name: 'Neelam Arora', email: `family2@${DOMAIN}` },
  ],
  staff: {
    ambala: { name: 'Dr. Meena Bansal', email: `staff.ambala@${DOMAIN}` },
    cantt: { name: 'Nurse Harleen Gill', email: `staff.cantt@${DOMAIN}` },
    chandigarh: { name: 'Dr. Arjun Malhotra', email: `staff.chandigarh@${DOMAIN}` },
    panchkula: { name: 'Ravi Saini', email: `staff.panchkula@${DOMAIN}` },
  } as Record<string, { name: string; email: string }>,
};

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Refusing to seed a production database');
  const reset = process.argv.includes('--reset');

  const existing = await prisma.user.count();
  if (existing > 0 && !reset) {
    console.error(`Database already has ${existing} users. Re-run with --reset to wipe and reseed.`);
    process.exitCode = 1;
    return;
  }

  const donors = generateDonors();
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.BCRYPT_ROUNDS); // once, shared by all demo users

  await prisma.$transaction(
    async (tx) => {
      if (reset) {
        await tx.$executeRaw`
          TRUNCATE "NotificationLog", "Donation", "DonorResponse", "BloodRequest",
                   "DonorProfile", "User", "Hospital" RESTART IDENTITY CASCADE
        `;
      }

      const hospitalIds: Record<string, string> = {};
      for (const h of HOSPITALS) {
        const created = await tx.hospital.create({
          data: {
            name: h.name,
            address: h.address,
            city: h.city,
            phone: h.phone,
            licenseNumber: `HR-DEMO-${h.key.toUpperCase()}`,
            verificationStatus: h.status,
          },
        });
        await setHospitalLocation(created.id, h.at, tx);
        hospitalIds[h.key] = created.id;
      }

      const base = { phone: '+91 90000 00000', passwordHash };
      await tx.user.createMany({
        data: [
          { ...base, ...FIXED_USERS.admin, role: 'ADMIN' },
          ...FIXED_USERS.family.map((u) => ({ ...base, ...u, role: 'FAMILY' as const })),
          ...Object.entries(FIXED_USERS.staff).map(([key, u]) => ({
            ...base,
            ...u,
            role: 'HOSPITAL_STAFF' as const,
            hospitalId: hospitalIds[key]!,
          })),
          ...donors.map((d) => ({ id: d.id, name: d.name, email: d.email, phone: d.phone, passwordHash, role: 'DONOR' as const })),
        ],
      });

      await tx.donorProfile.createMany({
        data: donors.map((d) => ({
          userId: d.id,
          bloodGroup: toDbBloodGroup(d.group),
          sex: d.sex,
          dateOfBirth: d.dateOfBirth,
          weightKg: d.weightKg,
          city: d.city,
          isAvailable: d.isAvailable,
          lastDonationAt: d.donations.at(-1) ?? null,
        })),
      });

      // All 150 locations in one parameterized UPDATE ... FROM (VALUES ...).
      const values = Prisma.join(donors.map((d) => Prisma.sql`(${d.id}::uuid, ${d.at.lng}::float8, ${d.at.lat}::float8)`));
      await tx.$executeRaw`
        UPDATE "DonorProfile" AS p
        SET "location" = ST_SetSRID(ST_MakePoint(v.lng, v.lat), 4326)::geography
        FROM (VALUES ${values}) AS v(id, lng, lat)
        WHERE p."userId" = v.id
      `;

      // Donation history at the verified hospital nearest to each donor.
      const verified = HOSPITALS.filter((h) => h.status === 'VERIFIED');
      await tx.donation.createMany({
        data: donors.flatMap((d) => {
          const hospitalId = hospitalIds[nearest(verified, d.at).key]!;
          return d.donations.map((donatedAt) => ({ donorId: d.id, hospitalId, donatedAt }));
        }),
      });
    },
    { timeout: 60_000 },
  );

  printSummary(donors);
}

function printSummary(donors: SeedDonor[]) {
  const byGroup = Object.fromEntries(BLOOD_GROUPS.map((g) => [g, donors.filter((d) => d.group === g).length]));
  const eligibleNow = donors.filter(
    (d) =>
      checkEligibility(
        { dateOfBirth: d.dateOfBirth, sex: d.sex, weightKg: d.weightKg, lastDonationAt: d.donations.at(-1) ?? null, isAvailable: d.isAvailable },
        NOW,
      ).eligible,
  ).length;
  const maxKm = Math.max(...donors.map((d) => Math.min(...DONOR_CENTRES.map((c) => distanceKm(c, d.at)))));
  const males = donors.filter((d) => d.sex === 'MALE').length;

  console.log('\nSeeded Pulse demo data');
  console.log(`  Hospitals: ${HOSPITALS.length} (${HOSPITALS.filter((h) => h.status === 'VERIFIED').length} verified, 1 pending)`);
  console.log(`  Donors:    ${donors.length} (${males} male / ${donors.length - males} female), ${eligibleNow} eligible right now`);
  console.log(`  Groups:    ${Object.entries(byGroup).map(([g, n]) => `${g} ${n}`).join(' · ')}`);
  console.log(`  Spread:    all donors within ${maxKm.toFixed(1)} km of Ambala or Chandigarh`);
  console.log(`  Donations: ${donors.reduce((s, d) => s + d.donations.length, 0)} history rows`);

  const staff = FIXED_USERS.staff;
  const rows: [string, string, string][] = [
    ['ADMIN', FIXED_USERS.admin.email, 'verify the pending hospital'],
    ['HOSPITAL_STAFF', staff.ambala!.email, 'Ambala City General Hospital'],
    ['HOSPITAL_STAFF', staff.cantt!.email, 'Cantonment Civil Hospital'],
    ['HOSPITAL_STAFF', staff.chandigarh!.email, 'Chandigarh City Hospital'],
    ['HOSPITAL_STAFF', staff.panchkula!.email, 'Shivalik Care Hospital (PENDING)'],
    ['FAMILY', FIXED_USERS.family[0]!.email, ''],
    ['FAMILY', FIXED_USERS.family[1]!.email, ''],
    ['DONOR', donors[0]!.email, 'O-, 3 km from Ambala City General, eligible now'],
    ['DONOR', donors[1]!.email, 'B+, near Chandigarh, donated 40 days ago (not yet eligible)'],
    ['DONOR', `donor003…donor${DONOR_COUNT}@${DOMAIN}`, 'random donors'],
  ];
  const w = Math.max(...rows.map((r) => r[1].length));
  console.log(`\nDemo logins (password for every account: ${DEMO_PASSWORD})`);
  for (const [role, email, note] of rows) console.log(`  ${role.padEnd(15)} ${email.padEnd(w)}  ${note}`);
  console.log('');
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
