// Product pictures: real type and size are checked, only this shop's products, and the picture shows up with a new version.
import { afterAll, beforeEach, expect, it } from 'vitest';
import type { Actor } from '@/server/services/core';
import { sellableProducts } from '@/server/services/catalog';
import { getProductImage, IMAGE_MAX, saveProductImage } from '@/server/services/product-image';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(), png = (n = 64) => { const b = new Uint8Array(n); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return b; };
const shop = async (name: string) => { const businessId = (await makeBusiness(db)).id; const actor: Actor = { id: (await makeUser(db, businessId, name, 'right-pass-1', 'ADMIN')).id, businessId, role: 'ADMIN' }; return { actor, product: (await db.product.create({ data: { businessId, name: 'Kurta', salePrice: 500 } })).id }; };
let a: Awaited<ReturnType<typeof shop>>;
beforeEach(async () => { await wipe(db); a = await shop('boss'); });
afterAll(() => db.$disconnect());

it('saves, replaces and removes a picture', async () => {
  expect((await sellableProducts(db, a.actor.businessId))[0]!.image).toBeNull();
  await saveProductImage(db, a.actor, a.product, png());
  const first = (await sellableProducts(db, a.actor.businessId))[0]!.image; expect(first).toBeTruthy();
  expect((await getProductImage(db, a.actor.businessId, a.product))!.mime).toBe('image/png');
  await new Promise((r) => setTimeout(r, 5)); await saveProductImage(db, a.actor, a.product, png(80));
  expect((await sellableProducts(db, a.actor.businessId))[0]!.image).not.toBe(first);
  await saveProductImage(db, a.actor, a.product, null); expect(await getProductImage(db, a.actor.businessId, a.product)).toBeNull();
  expect(await db.auditLog.count({ where: { action: 'product.image' } })).toBe(3);
});
it('refuses other files, files that are too large, and products of another shop', async () => {
  await expect(saveProductImage(db, a.actor, a.product, new TextEncoder().encode('<svg onload="x"/>'))).rejects.toMatchObject({ code: 'VALIDATION' });
  await expect(saveProductImage(db, a.actor, a.product, png(IMAGE_MAX + 1))).rejects.toMatchObject({ code: 'VALIDATION' });
  const other = await shop('boss2'); await saveProductImage(db, other.actor, other.product, png());
  await expect(saveProductImage(db, a.actor, other.product, png())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await getProductImage(db, a.actor.businessId, other.product)).toBeNull();
});
