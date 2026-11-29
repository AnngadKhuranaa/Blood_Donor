import { describe, expect, it } from 'vitest';
import type { RequestStatus } from '../src/generated/prisma/enums.js';
import { prisma } from '../src/lib/prisma.js';
import { expireOverdueRequests } from '../src/modules/requests/expire.service.js';
import { createRequest } from './fixtures/donors.js';
import { createHospital } from './helpers.js';

describe('expireOverdueRequests', () => {
  it('expires OPEN and PENDING_VERIFICATION requests past neededBy, and nothing else', async () => {
    const { id: hospitalId } = await createHospital();
    const now = new Date();
    const past = new Date(now.getTime() - 60_000);
    const future = new Date(now.getTime() + 60_000);

    const make = async (status: RequestStatus, neededBy: Date) => {
      const r = await createRequest({ hospitalId, group: 'O+', status });
      await prisma.bloodRequest.update({ where: { id: r.id }, data: { neededBy } });
      return r.id;
    };

    const overdueOpen = await make('OPEN', past);
    const overduePending = await make('PENDING_VERIFICATION', past);
    const futureOpen = await make('OPEN', future);
    const fulfilled = await make('FULFILLED', past);
    const cancelled = await make('CANCELLED', past);

    const expired = await expireOverdueRequests(now);
    expect(expired.sort()).toEqual([overdueOpen, overduePending].sort());

    const status = async (id: string) => (await prisma.bloodRequest.findUniqueOrThrow({ where: { id } })).status;
    expect(await status(overdueOpen)).toBe('EXPIRED');
    expect(await status(overduePending)).toBe('EXPIRED');
    expect(await status(futureOpen)).toBe('OPEN');
    expect(await status(fulfilled)).toBe('FULFILLED');
    expect(await status(cancelled)).toBe('CANCELLED');

    // Second run: nothing left to expire.
    expect(await expireOverdueRequests(now)).toEqual([]);
  });
});
