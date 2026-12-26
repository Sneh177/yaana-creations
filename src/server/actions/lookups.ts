'use server';
import { z } from 'zod';
import { runAction } from '@/server/action';
import { AppError } from '@/server/errors';
import { can } from '@/server/auth/permissions';
import { searchParties } from '@/server/services/catalog';

export async function findParties(input: { kind: 'CUSTOMER' | 'SUPPLIER'; text: string }) {
  return runAction('customer.manage', z.object({ kind: z.enum(['CUSTOMER', 'SUPPLIER']), text: z.string().max(100) }), input, async ({ db, user }, v) => {
    if (v.kind === 'SUPPLIER' && !can(user, 'supplier.manage')) throw new AppError('NOT_ALLOWED', 'You do not have permission to do this.');
    return searchParties(db, user.businessId, v.kind, v.text);
  });
}
