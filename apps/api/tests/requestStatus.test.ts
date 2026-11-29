import { describe, expect, it } from 'vitest';
import { assertTransition, canTransition, isTerminal } from '../src/domain/requestStatus.js';
import type { RequestStatus } from '../src/generated/prisma/enums.js';
import { AppError } from '../src/lib/errors.js';

const ALL: RequestStatus[] = ['PENDING_VERIFICATION', 'OPEN', 'FULFILLED', 'CANCELLED', 'EXPIRED', 'REJECTED'];

// Written out independently of TRANSITIONS so a wrong edit there fails here.
const LEGAL = new Set([
  'PENDING_VERIFICATION->OPEN',
  'PENDING_VERIFICATION->REJECTED',
  'PENDING_VERIFICATION->CANCELLED',
  'PENDING_VERIFICATION->EXPIRED',
  'OPEN->FULFILLED',
  'OPEN->CANCELLED',
  'OPEN->EXPIRED',
]);

const pairs = ALL.flatMap((from) => ALL.map((to) => ({ from, to, legal: LEGAL.has(`${from}->${to}`) })));

describe('request status state machine', () => {
  it.each(pairs.filter((p) => p.legal))('allows $from -> $to', ({ from, to }) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  it.each(pairs.filter((p) => !p.legal))('rejects $from -> $to with 409', ({ from, to }) => {
    expect(canTransition(from, to)).toBe(false);
    try {
      assertTransition(from, to);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).statusCode).toBe(409);
    }
  });

  it('key illegal cases from the spec', () => {
    expect(canTransition('PENDING_VERIFICATION', 'FULFILLED')).toBe(false); // unconfirmed can't be fulfilled
    expect(canTransition('OPEN', 'REJECTED')).toBe(false); // only family requests awaiting review
    expect(canTransition('OPEN', 'PENDING_VERIFICATION')).toBe(false); // no going back
    expect(canTransition('CANCELLED', 'OPEN')).toBe(false); // no reopening
  });

  it('terminal states have no way out', () => {
    expect(ALL.filter(isTerminal)).toEqual(['FULFILLED', 'CANCELLED', 'EXPIRED', 'REJECTED']);
  });
});
