import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { hashPassword } from '@/server/auth/password';
import { assertTestDatabase } from './test-db-guard';

if (existsSync('.env')) process.loadEnvFile('.env');

/** Client on the TEST database. Pool of 10 so locking tests really run in parallel. */
export function testDb() {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: assertTestDatabase(process.env.TEST_DATABASE_URL), max: 10 }) });
}

/** Empty every app table (test database only). */
export async function wipe(db: PrismaClient) {
  const rows = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

export async function makeBusiness(db: PrismaClient, overrides: { sessionIdleMinutes?: number } = {}) {
  return db.business.create({ data: { name: 'Test Shop', stateCode: '24', ...overrides } });
}

export async function makeUser(db: PrismaClient, businessId: string, username: string, password: string, role: 'ADMIN' | 'STAFF' = 'STAFF') {
  return db.user.create({ data: { businessId, username, name: username, role, passwordHash: await hashPassword(password) } });
}
