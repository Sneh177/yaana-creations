'use client';
import { useState } from 'react';
import { Field, Input, Select } from '@/components/ui';
import { STATES } from '@/lib/gst';
import { saveParty } from '@/server/actions/parties';
import { ActionDialog } from '../../payments/_components/action-dialog';
import { useTr } from '@/i18n/client';

export interface Supplier { id: string; name: string; stateCode: string }
export function SupplierDialog({ onDone, onClose }: { onDone: (s: Supplier) => void; onClose: () => void }) {
  const tr = useTr();
  const [v, setV] = useState({ name: '', phone: '', gstin: '', stateCode: '' }), fromGstin = v.gstin.length === 15 && v.gstin.slice(0, 2) in STATES ? v.gstin.slice(0, 2) : '';
  const box = (k: keyof typeof v) => ({ id: `s-${k}`, value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: k === 'gstin' ? e.target.value.toUpperCase().trim() : e.target.value }) });
  return (
    <ActionDialog title={tr('New supplier')} submitLabel={tr('Add supplier')} onClose={onClose} run={() => saveParty({ kind: 'SUPPLIER', ...v, stateCode: fromGstin || v.stateCode, address: '', openingBalance: '' })} onDone={(r) => onDone({ id: r.id, name: v.name.trim(), stateCode: fromGstin || v.stateCode })}>
      {(e) => <>
        <Field label={tr('Name')} htmlFor="s-name" error={e.name}><Input {...box('name')} autoFocus aria-invalid={!!e.name} /></Field>
        <Field label={tr('Phone')} optional htmlFor="s-phone" error={e.phone}><Input {...box('phone')} inputMode="tel" aria-invalid={!!e.phone} /></Field>
        <Field label={tr('GSTIN')} optional htmlFor="s-gstin" error={e.gstin}><Input {...box('gstin')} maxLength={15} aria-invalid={!!e.gstin} /></Field>
        <Field label={tr('State')} optional htmlFor="s-stateCode" error={e.stateCode} hint={tr('Decides between CGST + SGST and IGST')}><Select {...box('stateCode')} value={fromGstin || v.stateCode} disabled={!!fromGstin}><option value="">{tr('Same state as the shop')}</option>{Object.entries(STATES).map(([k, n]) => <option key={k} value={k}>{tr(n)}</option>)}</Select></Field>
      </>}
    </ActionDialog>
  );
}
