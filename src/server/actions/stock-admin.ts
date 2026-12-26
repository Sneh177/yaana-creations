'use server';
import { z } from 'zod';
import { parseQty } from '@/lib/money';
import { runAction } from '@/server/action';
import { zId, zText } from '@/server/services/core';
import { adjustStock as adjust } from '@/server/services/stock-admin';

const schema = z.object({
  productId: zId, reason: z.enum(['DAMAGED', 'LOST', 'FOUND', 'COUNT_CORRECTION']), shown: z.int(), note: zText(200), clientRequestId: zId,
  // zero is a real count, so this is not zQty
  qty: z.string().transform((s, ctx) => { const n = parseQty(s); if (n === null) { ctx.addIssue({ code: 'custom', message: 'Enter a quantity, like 10 or 2.5' }); return z.NEVER; } return n; }),
});
export async function adjustStock(input: z.input<typeof schema>) { return runAction('stock.adjust', schema, input, ({ db, user }, v) => adjust(db, user, v)); }
