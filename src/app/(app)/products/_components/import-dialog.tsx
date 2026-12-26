'use client';
// Import products from CSV: choose a file, see what is ready and what is wrong, then add (PRD-06).
import { useState, type SyntheticEvent } from 'react';
import { Download } from 'lucide-react';
import { Alert, Button, Field, inputClass } from '@/components/ui';
import { Dialog } from '@/components/ui/overlays';
import { importProducts } from '@/server/actions/products';
import type { ImportReport } from '@/server/services/products';
import { templateCsv } from '../_lib/csv';
import { useTr } from '@/i18n/client';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; // lib/xlsx.ts itself runs on the server only
export function download(name: string, content: string | Uint8Array<ArrayBuffer>) {
  const url = URL.createObjectURL(new Blob([content], { type: name.endsWith('.csv') ? 'text/csv;charset=utf-8' : XLSX }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ImportDialog({ onImported, onClose }: { onImported: (count: number) => void; onClose: () => void }) {
  const tr = useTr();
  const [result, setResult] = useState<ImportReport | null>(null), [text, setText] = useState(''), [busy, setBusy] = useState(false), [changed, setChanged] = useState(false);
  const problem = (message: string) => setResult({ problem: message, ignored: [], ready: 0, errors: [], saved: false });

  async function read(file?: File) {
    if (!file) return setResult(null);
    if (/\.xlsx?$/i.test(file.name)) return problem('This is an Excel workbook. In Excel choose File → Save As → “CSV UTF-8”, then import that file.');
    if (file.size > 800_000) return problem('This file is larger than 800 KB. Split it into smaller files.');
    let content = '';
    try { content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); } catch { return problem('This file could not be read. In Excel choose File → Save As → “CSV UTF-8”, then try again.'); }
    setText(content);
    await send(content, null);
  }
  /** The server checks the rows; it saves only when we confirm which rows are left out. */
  async function send(content: string, leaveOut: number[] | null) {
    setBusy(true); setChanged(false);
    try {
      const r = await importProducts({ text: content, leaveOut });
      if (!r.ok) problem(r.message); else if (r.data.saved) onImported(r.data.ready); else { setResult(r.data); setChanged(!!leaveOut); }
    } catch { problem('No connection. Nothing was added. Please try again.'); } finally { setBusy(false); }
  }
  const n = result?.ready ?? 0, bad = result?.errors.length ?? 0;

  return (
    <Dialog open onClose={onClose} title={tr('Import products')} size="lg" footer={<>
      <Button onClick={onClose}>{tr('Cancel')}</Button>
      <Button variant="primary" disabled={!n || busy} onClick={() => send(text, result!.errors.map((e) => e.row))}>{tr(`Add ${n || ''} ${n === 1 ? 'product' : 'products'}`)}</Button>
    </>}>
      <div className="grid gap-4">
        <p className="text-ink-2">{tr('Fill in the template in Excel, save it as “CSV UTF-8”, then choose it here. This adds new products; it doesn’t change existing ones.')}</p>
        <div><Button onClick={() => download('products-template.csv', templateCsv())}><Download size={16} aria-hidden />{tr('Download template')}</Button></div>
        <Field label={tr('CSV file')} htmlFor="import-file"><input id="import-file" type="file" accept=".csv,text/csv" className={`${inputClass} py-2`}
          {...{ onCancel: (e: SyntheticEvent) => e.stopPropagation() }} // closing the file window must not close this dialog (React's types lack it)
          onClick={(e) => { e.currentTarget.value = ''; setResult(null); }} // so a corrected file with the same name is read again
          onChange={(e) => read(e.target.files?.[0])} /></Field>
        <div aria-live="polite" className="grid gap-3">
          {busy && <p className="text-sm text-ink-2">{tr('Checking…')}</p>}
          {changed && <Alert tone="warn">{tr('Products changed meanwhile, so nothing was added. Look at the list again.')}</Alert>}
          {result?.problem && <Alert tone="err">{tr(result.problem)}</Alert>}
          {!!result?.ignored.length && <Alert tone="warn">{tr(`These columns are not used: ${result.ignored.join(', ')}. Compare the names with the template.`)}</Alert>}
          {n > 0 && <Alert tone="ok">{tr(`${n} ${n === 1 ? 'product is' : 'products are'} ready to add.`)}</Alert>}
          {bad > 0 && <>
            <Alert tone="warn">{tr(`${bad} ${bad === 1 ? 'row has a mistake and' : 'rows have mistakes and'} will be left out. Fix the file and import it again to add ${bad === 1 ? 'it' : 'them'}.`)}</Alert>
            <div className="max-h-56 overflow-y-auto rounded-md border border-line">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface-2 text-left"><tr><th className="px-3 py-2 font-semibold">{tr('Row')}</th><th className="px-3 py-2 font-semibold">{tr('Product')}</th><th className="px-3 py-2 font-semibold">{tr('What to fix')}</th></tr></thead>
                <tbody className="divide-y divide-line">{result!.errors.map((e) => <tr key={e.row} className="align-top"><td className="tnum px-3 py-2">{e.row}</td><td className="px-3 py-2">{e.name || '—'}</td><td className="px-3 py-2">{e.messages.map((m) => <p key={tr(m)}>{tr(m)}</p>)}</td></tr>)}</tbody>
              </table>
            </div>
          </>}
        </div>
      </div>
    </Dialog>
  );
}
