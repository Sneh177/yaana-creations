import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/health/route';

describe('/api/health (H4)', () => {
  it('answers without any database (DATABASE_URL pointing nowhere)', async () => {
    const saved = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgresql://nobody:x@127.0.0.1:1/none';
    try {
      const r = GET();
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ ok: true, app: 'up' });
    } finally { process.env.DATABASE_URL = saved; }
  });
  it('does not import the database module at all', () => {
    expect(readFileSync('src/app/api/health/route.ts', 'utf8')).not.toMatch(/server\/db|prisma/i);
  });
});
