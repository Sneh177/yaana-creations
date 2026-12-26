'use server';
import type { z } from 'zod';
import { runAction } from '@/server/action';
import { createSalesReturn, zSalesReturn } from '@/server/services/returns';

export async function saveReturn(input: z.input<typeof zSalesReturn>) { return runAction('return.create', zSalesReturn, input, ({ db, user }, v) => createSalesReturn(db, user, v)); }
