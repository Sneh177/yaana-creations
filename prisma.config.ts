// Prisma 7 configuration: schema location, migrations folder and the database URL for the CLI (migrate, studio).
// The running app does not use this file — it connects through src/server/db.ts.
import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

if (existsSync('.env')) process.loadEnvFile('.env'); // Node's built-in .env loader (no dotenv package)

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'node --env-file=.env --experimental-strip-types prisma/seed.ts' },
  // Not env(): that throws when unset, which breaks `prisma generate` on a clean checkout or an Amplify build
  // (no DATABASE_URL there). migrate/seed still fail clearly without it.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
