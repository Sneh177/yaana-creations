'use client';
import { Field, Select } from '@/components/ui';
import type { Mode } from '@/server/services/core';
import { useTr } from '@/i18n/client';

export type Refund = Mode | 'CREDIT';
/** How money goes back. Only a named customer can keep it as credit. */
export function RefundField({ value, set, hasCustomer }: { value: Refund; set: (r: Refund) => void; hasCustomer: boolean }) {
  const tr = useTr();
  return (
    <Field label={tr('Give the money back by')} htmlFor="refund">
      <Select id="refund" value={value} onChange={(e) => set(e.target.value as Refund)}>
        <option value="CASH">{tr('Cash')}</option><option value="UPI">{tr('UPI')}</option><option value="CARD">{tr('Card')}</option><option value="BANK">{tr('Bank')}</option>{hasCustomer && <option value="CREDIT">{tr('Keep as the customer’s credit')}</option>}
      </Select>
    </Field>
  );
}
