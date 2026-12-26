// WhatsApp sharing (PRT-05): one random secret link per bill. Nothing is ever sent automatically.
import { randomBytes } from 'node:crypto';
import type { Db } from '@/server/db';
import { AppError } from '@/server/errors';
import { milliOf, paiseOf } from '@/lib/money';
import { audit, inTx, type Actor } from './core';

export interface ShareLine { name: string; qty: number; unit: string; total: number }
export interface ShareInfo { path: string; shop: string; number: string; date: string; total: number; due: number; customerName?: string; phone: string; groupUrl: string | null; lines?: ShareLine[] }

/** Creates the link the first time, and gives the same one back later. */
export async function shareInvoice(db: Db, actor: Actor, id: string): Promise<ShareInfo> {
  const where = { id, businessId: actor.businessId };
  const token = await inTx(db, async (tx) => {
    const made = await tx.invoice.updateMany({ where: { ...where, status: 'FINAL', shareToken: null }, data: { shareToken: randomBytes(16).toString('base64url') } });
    if (made.count) await audit(tx, actor, 'invoice.share', 'Invoice', id);
    return (await tx.invoice.findFirst({ where: { ...where, status: 'FINAL' }, select: { shareToken: true } }))?.shareToken;
  });
  if (!token) throw new AppError('NOT_FOUND', 'Only a finished bill can be shared.');
  const i = await db.invoice.findFirstOrThrow({
    where,
    include: {
      party: true,
      business: { select: { name: true, whatsappGroupUrl: true } },
      lines: { orderBy: { lineNo: 'asc' }, select: { name: true, qty: true, unit: true, lineTotal: true } },
    },
  });
  const total = paiseOf(i.grandTotal);
  return {
    path: `/share/${token}`, shop: i.business.name, number: i.number!, date: i.date.toISOString(), total, due: total - paiseOf(i.amountReturned) - paiseOf(i.amountPaid),
    customerName: i.customerName ?? i.party?.name ?? '', phone: i.customerPhone ?? i.party?.phone ?? '', groupUrl: i.party?.groupInviteOk ? i.business.whatsappGroupUrl : null,
    lines: i.lines.map((l) => ({ name: l.name, qty: milliOf(l.qty), unit: l.unit, total: paiseOf(l.lineTotal) })),
  };
}

/** Admin: the old link stops working at once. Sharing again makes a new one. */
export async function revokeShare(db: Db, actor: Actor, id: string) {
  await inTx(db, async (tx) => {
    const n = await tx.invoice.updateMany({ where: { id, businessId: actor.businessId, shareToken: { not: null } }, data: { shareToken: null } });
    if (!n.count) throw new AppError('NOT_FOUND', 'This bill has no active link.');
    await audit(tx, actor, 'invoice.share_revoke', 'Invoice', id);
  });
}

/** The bill a link belongs to, or null for a wrong or revoked link. */
export async function sharedInvoice(db: Db, token: string) {
  if (!/^[\w-]{22}$/.test(token)) return null;
  return db.invoice.findUnique({ where: { shareToken: token }, select: { id: true, businessId: true } });
}
