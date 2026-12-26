'use server';
import { z } from 'zod';
import { runAction } from '@/server/action';
import { can } from '@/server/auth/permissions';
import { zId } from '@/server/services/core';
import { revokeShare, shareInvoice } from '@/server/services/share';

const schema = z.object({ invoiceId: zId });
export async function createShareLink(input: { invoiceId: string }) {
  return runAction('invoice.view', schema, input, async ({ db, user }, v) => ({ ...await shareInvoice(db, user, v.invoiceId), canRevoke: can(user, 'invoice.cancel') }));
}
export async function revokeShareLink(input: { invoiceId: string }) {
  return runAction('invoice.cancel', schema, input, async ({ db, user }, v) => { await revokeShare(db, user, v.invoiceId); });
}
