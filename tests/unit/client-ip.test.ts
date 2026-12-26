import { describe, expect, it } from 'vitest';
import { clientIp } from '@/server/auth/client-ip';

const h = (o: Record<string, string>) => new Headers(o);

describe('clientIp (H2: forged X-Forwarded-For ignored)', () => {
  it('returns null when no trusted header is configured, whatever the browser sends', () => {
    expect(clientIp(h({ 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '5.6.7.8' }), undefined)).toBeNull();
    expect(clientIp(h({ 'x-forwarded-for': '1.2.3.4' }), '')).toBeNull();
  });
  it('reads only the configured header, taking the value the proxy appended (last)', () => {
    expect(clientIp(h({ 'x-forwarded-for': 'forged, 203.0.113.9' }), 'X-Forwarded-For')).toBe('203.0.113.9');
    expect(clientIp(h({ 'x-forwarded-for': '1.2.3.4', 'x-real-ip': '198.51.100.7' }), 'x-real-ip')).toBe('198.51.100.7');
    expect(clientIp(h({}), 'x-real-ip')).toBeNull();
  });
});
