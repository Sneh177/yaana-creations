import { titled } from '@/i18n/server';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { listHeld } from '@/server/services/billing';
import { sellableProducts } from '@/server/services/catalog';
import { isWhatsappConnected } from '@/server/services/whatsapp';
import { PosScreen } from './_components/pos-screen';

export const generateMetadata = titled('Billing');

export default async function PosPage() {
  const user = await requirePermission('pos.use'), db = await getDb();
  const [products, held, b] = await Promise.all([
    sellableProducts(db, user.businessId), listHeld(db, user.businessId),
    db.business.findUniqueOrThrow({ where: { id: user.businessId }, select: { name: true, stateCode: true, gstRegistered: true, pricesIncludeTax: true, roundOffEnabled: true, negativeStock: true, upiId: true, autoPrint: true, receiptFormat: true, staffCanEditPrice: true } }),
  ]);
  return <PosScreen products={products} heldCount={held.length} userId={user.id} admin={can(user, 'product.manage')} canEditPrice={can({ role: user.role, business: b }, 'invoice.editPrice')} waConnected={isWhatsappConnected(db, user.businessId)}
    shop={{ name: b.name, stateCode: b.stateCode, gstRegistered: b.gstRegistered, pricesIncludeTax: b.pricesIncludeTax, roundOff: b.roundOffEnabled, stockRule: b.negativeStock, upiId: b.upiId ?? '', autoPrint: b.autoPrint, format: b.receiptFormat }} />;
}
