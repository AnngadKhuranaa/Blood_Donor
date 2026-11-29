import { describe, expect, it } from 'vitest';
import { canTransitionResponse, SYSTEM_CANCELLABLE } from '../src/domain/responseStatus.js';
import type { ResponseStatus } from '../src/generated/prisma/enums.js';

const ALL: ResponseStatus[] = ['NOTIFIED', 'ACCEPTED', 'DECLINED', 'ARRIVED', 'DONATED', 'NO_SHOW', 'CANCELLED_BY_SYSTEM'];

// Independent of RESPONSE_TRANSITIONS so a wrong edit there fails here.
const LEGAL = new Set([
  'NOTIFIED->ACCEPTED',
  'NOTIFIED->DECLINED',
  'NOTIFIED->CANCELLED_BY_SYSTEM',
  'ACCEPTED->ARRIVED',
  'ACCEPTED->NO_SHOW',
  'ACCEPTED->CANCELLED_BY_SYSTEM',
  'ARRIVED->DONATED',
  'ARRIVED->NO_SHOW',
]);

describe('response status state machine', () => {
  const pairs = ALL.flatMap((from) => ALL.map((to) => ({ from, to, legal: LEGAL.has(`${from}->${to}`) })));

  it.each(pairs)('$from -> $to: $legal', ({ from, to, legal }) => {
    expect(canTransitionResponse(from, to)).toBe(legal);
  });

  it('key rules', () => {
    expect(canTransitionResponse('ACCEPTED', 'DONATED')).toBe(false); // must be checked in (ARRIVED) first
    expect(canTransitionResponse('DECLINED', 'ACCEPTED')).toBe(false); // no change of heart via the API
    expect(canTransitionResponse('ARRIVED', 'CANCELLED_BY_SYSTEM')).toBe(false); // donor already in the building
  });

  it('system may cancel only those still waiting or on their way', () => {
    expect(SYSTEM_CANCELLABLE).toEqual(['NOTIFIED', 'ACCEPTED']);
  });
});
