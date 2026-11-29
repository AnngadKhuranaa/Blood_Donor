/** Test database URL, shared by vitest.config.ts (worker env) and globalSetup (main process). */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://pulse:pulse@localhost:5434/pulse_test?schema=public';
