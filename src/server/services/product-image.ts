// The picture of a product (D-038). Lists carry only `image`, the time of the last change, so an address changes with its picture.
import type { Db } from '@/server/db';
import { AppError } from '@/server/errors';
import { audit, inTx, type Actor } from './core';
import { imageType } from './settings';

export const IMAGE_MAX = 1024 * 1024; // the form shrinks a phone photo to well below this
const OWN = { image: { select: { updatedAt: true } } } as const;
type Own = { image: { updatedAt: Date } | null };
/** Sizes added together show the picture of the first one, until they get their own (D-054). */
export const WITH_IMAGE = { ...OWN, pictureFrom: { select: OWN } } as const;
export const imageVersion = (p: Own & { pictureFrom: Own | null }) => (p.image ?? p.pictureFrom?.image)?.updatedAt.getTime() ?? null;

/** null removes the picture. The caller has checked product.manage. */
export async function saveProductImage(db: Db, actor: Actor, productId: string, bytes: Uint8Array<ArrayBuffer> | null): Promise<void> {
  if (bytes && bytes.length > IMAGE_MAX) throw new AppError('VALIDATION', 'The picture must be 1 MB or smaller.');
  const mime = bytes && imageType(bytes);
  if (bytes && !mime) throw new AppError('VALIDATION', 'Choose a PNG, JPEG or WebP picture.');
  await inTx(db, async (tx) => {
    const p = await tx.product.findFirst({ where: { id: productId, businessId: actor.businessId }, select: { name: true, image: { select: { mime: true } } } });
    if (!p) throw new AppError('NOT_FOUND', 'This product was not found. Reload and try again.');
    if (bytes && mime) await tx.productImage.upsert({ where: { productId }, create: { productId, bytes, mime }, update: { bytes, mime } });
    else { await tx.productImage.deleteMany({ where: { productId } }); await tx.product.update({ where: { id: productId }, data: { pictureFromId: null } }); }
    await audit(tx, actor, 'product.image', 'Product', productId, { before: { name: p.name, picture: p.image?.mime ?? null }, after: { name: p.name, picture: mime } });
  });
}
export async function getProductImage(db: Db, businessId: string, productId: string) {
  const image = { select: { bytes: true, mime: true } };
  const p = await db.product.findFirst({ where: { id: productId, businessId }, select: { image, pictureFrom: { select: { image } } } });
  return p?.image ?? p?.pictureFrom?.image ?? null;
}
