// Gap-free document numbers per business + series + financial year. Must be called inside the same transaction
// that saves the document: the row lock is held until commit, and a rollback gives the number back.
import type { SeriesType } from '@/generated/prisma/enums';
import type { Tx } from '@/server/db';
import { defaultPrefix, fyCode, formatDocNumber } from '@/lib/numbering';

export async function nextDocNumber(tx: Tx, businessId: string, type: SeriesType, date = new Date()) {
  const fy = fyCode(date);
  // First document of the year creates the series; concurrent first calls are safe (ON CONFLICT).
  await tx.$executeRaw`
    INSERT INTO "NumberSeries" ("id", "businessId", "type", "fyCode", "prefix", "nextSeq")
    VALUES (gen_random_uuid(), ${businessId}::uuid, ${type}::"SeriesType", ${fy}, ${defaultPrefix(type, fy)}, 1)
    ON CONFLICT ("businessId", "type", "fyCode") DO NOTHING`;
  // UPDATE … RETURNING takes the same row lock as SELECT … FOR UPDATE: parallel bills queue here, one at a time.
  const rows = await tx.$queryRaw<{ seq: number; prefix: string }[]>`
    UPDATE "NumberSeries" SET "nextSeq" = "nextSeq" + 1
    WHERE "businessId" = ${businessId}::uuid AND "type" = ${type}::"SeriesType" AND "fyCode" = ${fy}
    RETURNING "nextSeq" - 1 AS seq, "prefix"`;
  const row = rows[0];
  if (!row) throw new Error('number series missing');
  return { seq: row.seq, fyCode: fy, number: formatDocNumber(row.prefix, row.seq) };
}
