import { describe, expect, it } from 'vitest';
import { safeNext } from '@/lib/safe-next';

describe('safeNext: post-sign-in redirect stays on this site (SEC open-redirect)', () => {
  it('keeps normal paths with query and hash', () => {
    expect(safeNext('/products?page=2')).toBe('/products?page=2');
    expect(safeNext('/invoices#latest')).toBe('/invoices#latest');
    expect(safeNext('/dashboard')).toBe('/dashboard');
  });
  it.each([
    ['backslash', '/\\evil.example'],
    ['tab', '/\t/evil.example'],
    ['newline', '/\n/evil.example'],
    ['protocol-relative', '//evil.example'],
    ['dot segment to //', '/.//evil.example'],
    ['encoded dot segment', '/%2e//evil.example'],
    ['absolute URL', 'https://evil.example/'],
    ['javascript:', 'javascript:alert(1)'],
    ['relative', 'evil.example'],
    ['empty', ''],
  ])('rejects %s', (_label, value) => {
    expect(safeNext(value)).toBeNull();
  });
  it('rejects missing values', () => {
    expect(safeNext(undefined)).toBeNull();
    expect(safeNext(null)).toBeNull();
  });
});
