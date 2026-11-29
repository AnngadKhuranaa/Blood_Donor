import { vi } from 'vitest';
import type { Jobs } from '../../src/queue/jobs.js';

/** In-memory stand-in for the BullMQ-backed Jobs: records what would have been enqueued. */
export function createMockJobs() {
  return {
    startMatching: vi.fn<Jobs['startMatching']>(async () => {}),
    scheduleExpansion: vi.fn<Jobs['scheduleExpansion']>(async () => {}),
    cancelExpansion: vi.fn<Jobs['cancelExpansion']>(async () => {}),
    notifyDonors: vi.fn<Jobs['notifyDonors']>(async () => {}),
  } satisfies Jobs;
}

export type MockJobs = ReturnType<typeof createMockJobs>;
