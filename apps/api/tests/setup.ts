import { afterAll, beforeEach } from 'vitest';
import { prisma } from '../src/lib/prisma.js';

// Every test starts from empty tables.
beforeEach(async () => {
  await prisma.$executeRaw`
    TRUNCATE "NotificationLog", "Donation", "DonorResponse", "BloodRequest",
             "DonorProfile", "User", "Hospital" RESTART IDENTITY CASCADE
  `;
});

afterAll(async () => {
  await prisma.$disconnect();
});
