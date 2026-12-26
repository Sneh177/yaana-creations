import { describe, expect, it } from 'vitest';
import { sameOrigin } from '@/server/http';

const req = (headers: Record<string, string>) => new Request('http://localhost:3000/api/admin/smoke-test', { method: 'POST', headers });

describe('sameOrigin (H3)', () => {
  it('accepts the same host, including 127.0.0.1 (the Phase 5 check refused it)', () => {
    expect(sameOrigin(req({ origin: 'http://localhost:3000', host: 'localhost:3000' }), false)).toBe(true);
    expect(sameOrigin(req({ origin: 'http://127.0.0.1:3000', host: '127.0.0.1:3000' }), false)).toBe(true);
  });
  it('refuses another site, "null", a malformed value and a missing Origin', () => {
    expect(sameOrigin(req({ origin: 'https://evil.example', host: 'localhost:3000' }), false)).toBe(false);
    expect(sameOrigin(req({ origin: 'null', host: 'localhost:3000' }), false)).toBe(false);
    expect(sameOrigin(req({ origin: 'not a url', host: 'localhost:3000' }), false)).toBe(false);
    expect(sameOrigin(req({ host: 'localhost:3000' }), false)).toBe(false);
  });
  it('uses X-Forwarded-Host only when the platform is trusted to set it', () => {
    const r = () => req({ origin: 'https://shop.example', host: 'internal:3000', 'x-forwarded-host': 'shop.example' });
    expect(sameOrigin(r(), false)).toBe(false);
    expect(sameOrigin(r(), true)).toBe(true);
  });
});
