// L2: tests wipe their database, so they run only on a database whose NAME ends in "_test" (comparing URL text is not
// enough: localhost vs 127.0.0.1 would point two different-looking URLs at the same dev database).
export function assertTestDatabase(url: string | undefined): string {
  if (!url) throw new Error('TEST_DATABASE_URL is not set — run `npm run db:local -- init` or see .env.example');
  const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  if (!name.endsWith('_test')) throw new Error(`Refusing to run tests: database "${name}" does not end in "_test" (tests wipe it)`);
  return url;
}
