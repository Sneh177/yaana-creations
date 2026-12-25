// Copies Prisma's migration SQL into the Amplify backend's migrations/ folder, which Amplify applies on deploy
// (never run `prisma migrate dev` against Amplify — docs/HOSTING_AMPLIFY.md §4). Existing files are left as they are.
// shortcut: target folder name taken from AWS docs; confirm it on the first real deploy (AMPLIFY_MIGRATIONS_DIR overrides).
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const out = process.env.AMPLIFY_MIGRATIONS_DIR || join('amplify', 'migrations');
mkdirSync(out, { recursive: true });
const dirs = readdirSync('prisma/migrations', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
let added = 0;
for (const d of dirs) {
  const target = join(out, `${d}.sql`);
  if (existsSync(target)) continue;
  copyFileSync(join('prisma/migrations', d, 'migration.sql'), target);
  console.log(`added ${target}`); added++;
}
console.log(`${added} new, ${dirs.length} total migrations in ${out}`);
