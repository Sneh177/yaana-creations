import { titled } from '@/i18n/server';
import { ymd } from '@/lib/dates';
import { requirePermission } from '@/server/auth/current-user';
import { getDb } from '@/server/db';
import { sellableProducts } from '@/server/services/catalog';
import { bankChoices } from '@/server/services/payments';
import { lastPurchasePrices, shopTax } from '@/server/services/purchases';
import { PurchaseForm } from './purchase-form';

export const generateMetadata = titled('New purchase');

export default async function NewPurchasePage() {
  const user = await requirePermission('purchase.manage'), db = await getDb(), b = user.businessId;
  const [products, lastPrices, banks, shop] = await Promise.all([sellableProducts(db, b), lastPurchasePrices(db, b), bankChoices(db, b), shopTax(db, b)]);
  return <PurchaseForm userId={user.id} products={products} lastPrices={lastPrices} banks={banks} today={ymd()} shop={shop} />;
}
