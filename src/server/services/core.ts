// Shared by every document service: who is acting, idempotency, audit rows, validation pieces.
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import type { Db, Tx } from '@/server/db';
import { parsePaise, parseQty } from '@/lib/money';
import { isYmd } from '@/lib/dates';

/** The signed-in person, as services need it (tests pass a plain object). */
export interface Actor { id: string; businessId: string; role: 'ADMIN' | 'STAFF'; business?: { staffCanEditPrice: boolean } }

const code = (e: unknown) => (e as { code?: string } | null)?.code;
export const isUniqueViolation = (e: unknown) => code(e) === 'P2002';

/** Runs `create` once per clientRequestId (D-022). A replay, or a double click running in parallel, gets the first result back:
 *  the loser hits the unique clientRequestId, its whole transaction rolls back, and `find` returns the winner's document. */
export async function idempotent<T>(find: () => Promise<T | null>, create: () => Promise<T>): Promise<T> {
  const before = await find();
  if (before) return before;
  try { return await create(); } catch (e) {
    if (isUniqueViolation(e)) { const now = await find(); if (now) return now; }
    throw e;
  }
}

/** Long enough for a queue of parallel bills on the small pool. Never nest: document lines must be written in the same top-level transaction. */
export const inTx = <T>(db: Db, fn: (tx: Tx) => Promise<T>) => db.$transaction(fn, { maxWait: 10_000, timeout: 20_000 });

export function audit(tx: Pick<Tx, 'auditLog'>, actor: Pick<Actor, 'id' | 'businessId'>, action: string, entityType: string, entityId: string, change: { before?: Prisma.InputJsonValue; after?: Prisma.InputJsonValue } = {}) {
  return tx.auditLog.create({ data: { businessId: actor.businessId, userId: actor.id, action, entityType, entityId, ...change } });
}

/** Shop and customer/supplier details as they are today, stored on a finished document so that a reprint never changes. */
export interface PrintInfo { shop: PrintWho & { email: string | null }; party: PrintWho | null; items?: Record<string, PrintItem> }
/** Debit notes only, by purchase line: purchase lines keep no name, HSN or unit of their own. */
interface PrintItem { name: string; hsn: string | null; unit: string }
interface PrintWho { name: string; address: string | null; phone: string | null; gstin: string | null; stateCode: string | null }
export async function printInfo(tx: Tx, businessId: string, partyId: string | null | undefined): Promise<Prisma.InputJsonObject> {
  const who = { name: true, address: true, phone: true, gstin: true, stateCode: true } as const;
  const shop = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { ...who, email: true } });
  const party = partyId ? await tx.party.findFirst({ where: { id: partyId, businessId }, select: who }) : null;
  return { shop, party } satisfies PrintInfo;
}

// ── Zod pieces: money and quantities travel as strings and become whole paise / thousandths ──
const fixed = (parse: (s: string) => number | null, message: string) =>
  z.string().transform((s, ctx) => { const n = parse(s); if (n === null) { ctx.addIssue({ code: 'custom', message }); return z.NEVER; } return n; });
export const zMoney = fixed(parsePaise, 'Enter an amount in rupees, like 120 or 99.50');
export const zQty = fixed(parseQty, 'Enter a quantity, like 10 or 2.5').refine((n) => n > 0, 'Enter a quantity above zero');
export const zDate = z.string().refine(isYmd, 'Choose a date');
export const zId = z.uuid();
export const zText = (max: number) => z.string().trim().max(max, `Use ${max} letters or fewer`);
export const zReason = z.string().trim().min(3, 'Write a short reason').max(200, 'Use 200 letters or fewer');
export const zMode = z.enum(['CASH', 'UPI', 'CARD', 'BANK']);
export type Mode = z.infer<typeof zMode>;
