'use server';
import { z } from 'zod';
import { runAction } from '@/server/action';
import { zId } from '@/server/services/core';
import { connectWhatsapp, disconnectWhatsapp, getWhatsappStatus, sendBillViaWhatsapp } from '@/server/services/whatsapp';

const emptySchema = z.object({});
const sendSchema = z.object({
  invoiceId: zId,
  phone: z.string().trim().max(32),
  origin: z.string().trim().max(200),
});

export async function waStatus() {
  return runAction('settings.manage', emptySchema, {}, async ({ db, user }) => getWhatsappStatus(db, user.businessId));
}

export async function waConnect() {
  return runAction('settings.manage', emptySchema, {}, async ({ db, user }) => connectWhatsapp(db, user.businessId));
}

export async function waDisconnect() {
  return runAction('settings.manage', emptySchema, {}, async ({ db, user }) => disconnectWhatsapp(db, user.businessId));
}

export async function waSendBill(input: { invoiceId: string; phone: string; origin: string }) {
  return runAction('pos.use', sendSchema, input, async ({ db, user }, v) => sendBillViaWhatsapp(db, user, v.invoiceId, v.phone, v.origin));
}
