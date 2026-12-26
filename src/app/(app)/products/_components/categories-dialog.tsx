'use client';
// Add and rename categories (PRD-04). Suggests the usual ones for a clothing shop when there are none yet.
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Input } from '@/components/ui';
import { Dialog, useToast } from '@/components/ui/overlays';
import { saveCategory } from '@/server/actions/products';
import type { CategoryView } from '@/server/services/products';
import { useTr } from '@/i18n/client';

export const FIRST_CATEGORIES = ['Men', 'Women', 'Kids'];

export function CategoriesDialog({ categories, onClose }: { categories: CategoryView[]; onClose: () => void }) {
  const tr = useTr();
  const toast = useToast(), router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');

  async function save(names: string[], id?: string) {
    setBusy(true); setError('');
    try {
      for (const name of names) { const r = await saveCategory({ id, name }); if (!r.ok) { setError(r.message); return false; } }
      toast({ tone: 'ok', message: id ? 'Category renamed' : names.length > 1 ? 'Categories added' : 'Category added' });
      return true;
    } catch { setError('No connection. Please try again.'); return false; } finally { setBusy(false); router.refresh(); }
  }
  async function submit(e: FormEvent<HTMLFormElement>, id?: string) {
    e.preventDefault();
    const form = e.currentTarget, name = String(new FormData(form).get('name'));
    if (await save([name], id) && !id) form.reset();
  }

  return (
    <Dialog open onClose={onClose} title={tr('Categories')} footer={<Button onClick={onClose}>{tr('Close')}</Button>}>
      <div className="grid gap-4">
        {error && <Alert tone="err">{tr(error)}</Alert>}
        {categories.length === 0 && <Alert tone="info"><span className="flex flex-wrap items-center gap-3">{tr(`Start with ${FIRST_CATEGORIES.join(', ')}?`)}<Button size="sm" disabled={busy} onClick={() => save(FIRST_CATEGORIES)}>{tr('Add these three')}</Button></span></Alert>}
        <form className="flex gap-2" onSubmit={(e) => submit(e)}><Input name="name" aria-label={tr('New category')} placeholder={tr('New category')} autoComplete="off" maxLength={60} required /><Button className="h-10" type="submit" variant="primary" disabled={busy}>{tr('Add')}</Button></form>
        {categories.length > 0 && <ul className="grid max-h-80 gap-2 overflow-y-auto p-0.5">{categories.map((c) => (
          <li key={c.id}><form className="flex gap-2" onSubmit={(e) => submit(e, c.id)}><Input name="name" aria-label={tr(`Name of ${c.name}`)} defaultValue={c.name} autoComplete="off" maxLength={60} required /><Button className="h-10" type="submit" aria-label={tr(`Rename ${c.name}`)} disabled={busy}>{tr('Rename')}</Button></form></li>
        ))}</ul>}
      </div>
    </Dialog>
  );
}
