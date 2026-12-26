'use server';
import { z } from 'zod';
import { getTr } from '@/i18n/server';
import { toXlsx } from '@/lib/xlsx';
import { runAction } from '@/server/action';
import { zId } from '@/server/services/core';
import * as products from '@/server/services/products';
import { FIELDS, MAX_VARIANTS, SHOWS, type Field, type Filter, type RawProduct } from '@/app/(app)/products/_lib/rules';

const raw = z.object(Object.fromEntries(FIELDS.map((f) => [f, z.string().max(200)])) as Record<Field, z.ZodString>);
const product = z.object({ id: zId, raw, active: z.boolean() });
type ProductInput = { id: string; raw: RawProduct; active: boolean };
export async function createProduct(input: ProductInput) { return runAction('product.manage', product, input, ({ db, user }, v) => products.createProduct(db, user, v)); }
export async function updateProduct(input: ProductInput) { return runAction('product.manage', product, input, ({ db, user }, v) => products.updateProduct(db, user, v)); }
const variants = z.object({ raw, active: z.boolean(), variants: z.array(z.object({ id: zId, size: z.string().max(200), colour: z.string().max(200), stock: z.string().max(200) })).min(1).max(MAX_VARIANTS, `Add up to ${MAX_VARIANTS} at a time.`) });
export async function createVariants(input: { raw: RawProduct; active: boolean; variants: products.Variant[] }) { return runAction('product.manage', variants, input, ({ db, user }, v) => products.createVariants(db, user, v)); }

const category = z.object({ id: zId.optional(), name: z.string().trim().min(1, 'Enter a name').max(60, 'Use 60 letters or fewer') });
export async function saveCategory(input: { id?: string; name: string }) { return runAction('product.manage', category, input, ({ db, user }, v) => products.saveCategory(db, user, v)); }

export async function issueBarcode() { return runAction('product.manage', z.undefined(), undefined, ({ db, user }) => products.issueBarcode(db, user.businessId)); }
export async function findBarcode(code: string) { return runAction('product.view', z.string().regex(/^\d{8,14}$/), code, ({ db, user }, v) => products.productByBarcode(db, user, v)); }

const file = z.object({ text: z.string().max(900_000, 'This file is too large. Split it into smaller files.'), leaveOut: z.array(z.int()).max(5000).nullable() });
/** leaveOut null = only check the file. */
export async function importProducts(input: { text: string; leaveOut: number[] | null }) { return runAction('product.manage', file, input, ({ db, user }, v) => products.importProducts(db, user, v.text, v.leaveOut)); }

const filter = z.object({ text: z.string().max(200), category: z.union([z.literal(''), zId]), show: z.enum(SHOWS) });
export async function exportProducts(input: Filter) { return runAction('product.manage', filter, input, async ({ db, user }, v) => {
  const { sheet, count } = await products.exportProducts(db, user, v);
  return { file: toXlsx(sheet, await getTr()), count };
}); }
