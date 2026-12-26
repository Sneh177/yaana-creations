'use server';
import { z } from 'zod';
import { runAction } from '@/server/action';
import { zId } from '@/server/services/core';
import { cancelInvoice, discardHeld, finaliseInvoice, holdBill, listHeld, openHeld, zCancel, zCart, zInvoice } from '@/server/services/billing';

const zOne = z.object({ id: zId });
export async function finishBill(input: z.input<typeof zInvoice>) { return runAction('pos.use', zInvoice, input, ({ db, user }, v) => finaliseInvoice(db, user, v)); }
export async function holdCart(input: z.input<typeof zCart>) { return runAction('pos.use', zCart, input, ({ db, user }, v) => holdBill(db, user, v)); }
export async function heldBills() { return runAction('pos.use', z.object({}), {}, ({ db, user }) => listHeld(db, user.businessId)); }
export async function resumeHeld(input: { id: string }) { return runAction('pos.use', zOne, input, ({ db, user }, v) => openHeld(db, user.businessId, v.id)); }
export async function removeHeld(input: { id: string }) { return runAction('pos.use', zOne, input, async ({ db, user }, v) => { await discardHeld(db, user, v.id); return null; }); }
export async function cancelBill(input: z.input<typeof zCancel>) { return runAction('invoice.cancel', zCancel, input, ({ db, user }, v) => cancelInvoice(db, user, v)); }
