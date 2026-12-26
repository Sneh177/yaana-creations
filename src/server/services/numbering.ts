// Gap-free document numbers per business + series + financial year. Must be called inside the same transaction
// that saves the document: the row lock is held until commit, and a rollback gives the number back.
import type { SeriesType } from '@/generated/prisma/enums';
import type { Db, Tx } from '@/server/db';
import { carryPrefix, defaultPrefix, fyCode, formatDocNumber } from '@/lib/numbering';

/** Prefix of a year that has no series yet: last year's, or the standard one. */
export async function startPrefix(db: Db | Tx, businessId: string, type: SeriesType, fy: string) {
  const last = await db.numberSeries.findFirst({ where: { businessId, type, fyCode: { lt: fy } }, orderBy: { fyCode: 'desc' }, select: { prefix: true, fyCode: true } });
  return last ? carryPrefix(last.prefix, last.fyCode, fy) : defaultPrefix(type, fy);
}

export async function nextDocNumber(tx: Tx, businessId: string, type: SeriesType, date = new Date()) {
  const fy = fyCode(date);
  // UPDATE … RETURNING takes the same row lock as SELECT … FOR UPDATE: parallel bills queue here, one at a time.
  const take = async () => (await tx.$queryRaw<{ seq: number; prefix: string }[]>`
    UPDATE "NumberSeries" SET "nextSeq" = "nextSeq" + 1
    WHERE "businessId" = ${businessId}::uuid AND "type" = ${type}::"SeriesType" AND "fyCode" = ${fy}
    RETURNING "nextSeq" - 1 AS seq, "prefix"`)[0];
  let row = await take();
  if (!row) { // first document of the year; concurrent first calls are safe (ON CONFLICT)
    await tx.$executeRaw`
      INSERT INTO "NumberSeries" ("id", "businessId", "type", "fyCode", "prefix", "nextSeq")
      VALUES (gen_random_uuid(), ${businessId}::uuid, ${type}::"SeriesType", ${fy}, ${await startPrefix(tx, businessId, type, fy)}, 1)
      ON CONFLICT ("businessId", "type", "fyCode") DO NOTHING`;
    row = await take();
  }
  if (!row) throw new Error('number series missing');
  return { seq: row.seq, fyCode: fy, number: formatDocNumber(row.prefix, row.seq) };
}
