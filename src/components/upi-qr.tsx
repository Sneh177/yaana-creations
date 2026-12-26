// QR code for the cashier to show the customer. The cashier confirms by hand that the money arrived.
import { useTr } from '@/i18n/client';
import { rupees } from '@/lib/money';
import { upiQrSrc } from './print/upi';

export function UpiQr({ upiId, name, amount, note }: { upiId: string; name: string; amount: number; note: string }) {
  const tr = useTr();
  if (!upiId.trim() || amount <= 0) return null;
  return (
    <figure className="grid justify-items-center gap-2 rounded-lg border border-line bg-white p-4 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element -- generated here, nothing to optimise */}
      <img src={upiQrSrc({ upiId, name, amount, note })} alt={`UPI QR code to pay ${rupees(amount)} to ${name}`} className="size-48" />
      <figcaption>
        <p className="tnum text-lg font-semibold">{rupees(amount)}</p>
        <p className="text-sm text-ink-2">{tr(`Scan with any UPI app to pay ${name}`)}</p>
        <p className="mt-2 text-sm font-medium text-warn">{tr('Check that the money has arrived in your UPI app or bank before you finish.')}</p>
      </figcaption>
    </figure>
  );
}
