import { defineConfig } from 'vitest/config';

import { TEST_DATABASE_URL } from './tests/testDb.js';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['tests/globalSetup.ts'],
    setupFiles: ['tests/setup.ts'],
    // Integration tests share one database and truncate it between tests.
    fileParallelism: false,
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      // Separate DB so tests never touch dev data; created + migrated in tests/globalSetup.ts
      DATABASE_URL: TEST_DATABASE_URL,
      JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret-0000',
      JWT_REFRESH_SECRET: 'test-refresh-secret-test-refresh-secret-000',
      BCRYPT_ROUNDS: '4',
      // Tests assume the real 6 h cooldown even if apps/api/.env shortens it for local testing.
      ALERT_COOLDOWN_MINUTES: '',
    },
  },
});
