import { describe, expect, it } from 'vitest';
import { hashPassword, passwordProblem, verifyPassword } from '@/server/auth/password';
import { can } from '@/server/auth/permissions';
import { defaultPrefix, fyCode, formatDocNumber } from '@/lib/numbering';
import { hashToken } from '@/server/auth/auth-service';

describe('password hashing (SEC-02)', () => {
  it('verifies the right password and rejects a wrong one', async () => {
    const h = await hashPassword('correct horse 42');
    expect(h.startsWith('scrypt$32768$8$1$')).toBe(true);
    expect(await verifyPassword('correct horse 42', h)).toBe(true);
    expect(await verifyPassword('correct horse 43', h)).toBe(false);
  });
  it('uses a new salt every time', async () => {
    expect(await hashPassword('same-password')).not.toBe(await hashPassword('same-password'));
  });
  it('rejects malformed stored hashes instead of throwing', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });
  it('password policy: length and common passwords', () => {
    expect(passwordProblem('short')).toMatch(/8 characters/);
    expect(passwordProblem('Password1')).toMatch(/common/);
    expect(passwordProblem('a-good-long-pass')).toBeNull();
  });
});

describe('session tokens', () => {
  it('stores only a SHA-256 hash of the token', () => {
    expect(hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('permissions (PRODUCT_REQUIREMENTS §3)', () => {
  const admin = { role: 'ADMIN' as const, business: { staffCanEditPrice: false } };
  const staff = { role: 'STAFF' as const, business: { staffCanEditPrice: false } };
  it('both roles can bill, receive payments and return', () => {
    for (const a of ['pos.use', 'payment.receive', 'return.create', 'customer.manage', 'product.view', 'label.print'] as const) {
      expect(can(admin, a)).toBe(true); expect(can(staff, a)).toBe(true);
    }
  });
  it('only Admin cancels invoices, manages products, purchases, expenses, settings and users', () => {
    for (const a of ['invoice.cancel', 'product.manage', 'stock.adjust', 'purchase.manage', 'expense.manage', 'settings.manage', 'user.manage', 'audit.view', 'report.all', 'dashboard.full'] as const) {
      expect(can(admin, a)).toBe(true); expect(can(staff, a)).toBe(false);
    }
  });
  it('staff may change prices only when the business setting allows it', () => {
    expect(can(staff, 'invoice.editPrice')).toBe(false);
    expect(can({ role: 'STAFF', business: { staffCanEditPrice: true } }, 'invoice.editPrice')).toBe(true);
  });
});

describe('financial year numbering', () => {
  it('uses India time and the April–March year', () => {
    expect(fyCode(new Date('2026-12-25T10:00:00+05:30'))).toBe('2627');
    expect(fyCode(new Date('2027-03-31T23:59:00+05:30'))).toBe('2627');
    expect(fyCode(new Date('2027-04-01T00:30:00+05:30'))).toBe('2728'); // 19:00 UTC on 31 March
  });
  it('formats numbers', () => {
    expect(formatDocNumber(defaultPrefix('INVOICE', '2627'), 7)).toBe('INV/26-27/0007');
    expect(defaultPrefix('CREDIT_NOTE', '2627')).toBe('CN/26-27/');
  });
});
