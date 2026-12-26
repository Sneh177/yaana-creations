// Brings the separate test database (TEST_DATABASE_URL, never the dev database) up to the latest migrations.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Client } from 'pg';
import { assertTestDatabase } from './test-db-guard';

export default async function setup() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const url = assertTestDatabase(process.env.TEST_DATABASE_URL);
  // Tests wipe the database, so only one run may use it: a second one waits a minute, then stops. The lock ends with this connection.
  const lock = new Client({ connectionString: url });
  lock.on('error', () => {});
  await lock.connect();
  await lock.query("SET lock_timeout = '60s'");
  await lock.query('SELECT pg_advisory_lock(7310)').catch(async (e: { code?: string }) => {
    await lock.end();
    throw e.code === '55P03' ? new Error(`Another test run is using ${new URL(url).pathname.slice(1)}. Wait for it, or set TEST_DATABASE_URL to your own test database.`) : e;
  });
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: { ...process.env, DATABASE_URL: url } });
  return () => lock.end();
}
