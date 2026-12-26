import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { cookieSecure } from '@/server/auth/cookie';
import { safeNext } from '@/lib/safe-next';
import { assertTestDatabase } from '../test-db-guard';

describe('Phase 6.0 small fixes', () => {
  it('L1: the seed refuses a database that is not on this computer', () => {
    let out = '';
    try {
      execFileSync(process.execPath, ['prisma/seed.ts'], {
        encoding: 'utf8', stdio: 'pipe',
        env: { ...process.env, DATABASE_URL: 'postgresql://u:p@db.example.com:5432/live', SEED_ADMIN_PASSWORD: 'x', SEED_STAFF_PASSWORD: 'y' },
      });
    } catch (e) { out = String((e as { stderr?: string }).stderr); }
    expect(out).toMatch(/Refusing to seed: DATABASE_URL points at "db.example.com"/);
  });

  it('L2: tests refuse a database whose name does not end in _test', () => {
    expect(() => assertTestDatabase('postgresql://u:p@127.0.0.1:5433/yaana_dev')).toThrow(/does not end in "_test"/);
    expect(() => assertTestDatabase(undefined)).toThrow(/not set/);
    expect(assertTestDatabase('postgresql://u:p@localhost:5433/yaana_a_test')).toContain('yaana_a_test');
  });

  it('L5: SESSION_COOKIE_SECURE=false is ignored in production', () => {
    expect(cookieSecure({ NODE_ENV: 'production', SESSION_COOKIE_SECURE: 'false' })).toBe(true);
    expect(cookieSecure({ NODE_ENV: 'development', SESSION_COOKIE_SECURE: 'false' })).toBe(false);
    expect(cookieSecure({ NODE_ENV: 'development' })).toBe(true);
  });

  it('L6: an over-long next link is dropped instead of breaking sign-in', () => {
    expect(safeNext('/products?q=' + 'a'.repeat(300))).toBeNull();
    expect(safeNext('/products?q=soap')).toBe('/products?q=soap');
  });
});
