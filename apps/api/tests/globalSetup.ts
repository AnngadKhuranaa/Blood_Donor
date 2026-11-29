import { execSync } from 'node:child_process';
import pg from 'pg';
import { TEST_DATABASE_URL } from './testDb.js';

/** Creates the test database if needed and applies all migrations to it (once per test run). */
export default async function globalSetup() {
  const url = TEST_DATABASE_URL;
  const dbName = new URL(url).pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(dbName) || !dbName.endsWith('_test')) {
    // Guard: tests truncate tables, so refuse anything that isn't clearly a test DB.
    throw new Error(`Refusing to run tests against non-test database "${dbName}"`);
  }

  const admin = new pg.Client({ connectionString: url.replace(`/${dbName}`, '/postgres') });
  await admin.connect();
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  // CREATE DATABASE can't take a bind parameter; dbName is validated by the regex above.
  if (!rowCount) await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
