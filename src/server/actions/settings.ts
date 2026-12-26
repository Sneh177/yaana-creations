'use server';
import { z } from 'zod';
import { runAction } from '@/server/action';
import * as s from '@/server/services/settings';

const none = async (p: Promise<unknown>) => { await p; return null; };
export async function saveShop(input: z.input<typeof s.shopSchema>) { return runAction('settings.manage', s.shopSchema, input, ({ db, user }, v) => none(s.saveSettings(db, user, v))); }
export async function saveBilling(input: z.input<typeof s.billingSchema>) { return runAction('settings.manage', s.billingSchema, input, ({ db, user }, v) => none(s.saveSettings(db, user, v))); }
export async function savePrinting(input: z.input<typeof s.printingSchema>) { return runAction('settings.manage', s.printingSchema, input, ({ db, user }, v) => none(s.saveSettings(db, user, v))); }
export async function saveOther(input: z.input<typeof s.otherSchema>) { return runAction('settings.manage', s.otherSchema, input, ({ db, user }, v) => none(s.saveSettings(db, user, v))); }
export async function saveSeries(input: z.input<typeof s.seriesSchema>) { return runAction('settings.manage', s.seriesSchema, input, ({ db, user }, v) => none(s.saveSeries(db, user, v))); }
export async function saveAccount(input: z.input<typeof s.accountSchema>) { return runAction('settings.manage', s.accountSchema, input, ({ db, user }, v) => s.saveAccount(db, user, v)); }
export async function setOpeningBalance(input: z.input<typeof s.openingSchema>) { return runAction('settings.manage', s.openingSchema, input, ({ db, user }, v) => none(s.setOpeningBalance(db, user, v))); }
export async function setAccountActive(input: { id: string; active: boolean }) {
  return runAction('settings.manage', z.object({ id: z.uuid(), active: z.boolean() }), input, ({ db, user }, v) => none(s.setAccountActive(db, user, v)));
}
