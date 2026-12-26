'use server';
import { z } from 'zod';
import { runAction } from '@/server/action';
import { partySchema, saveParty as save, setPartyActive as setActive } from '@/server/services/parties';

/** Contract (TEAM_PLAN): everything as typed. `id` = edit. Staff may add customers and edit contact details; suppliers are Admin only. */
export async function saveParty(input: z.input<typeof partySchema>) {
  return runAction('customer.manage', partySchema, input, ({ db, user }, v) => save(db, user, v));
}
export async function setPartyActive(input: { id: string; active: boolean }) {
  return runAction('supplier.manage', z.object({ id: z.uuid(), active: z.boolean() }), input, async ({ db, user }, v) => { await setActive(db, user, v); return null; });
}
