'use client';
import { useEffect } from 'react';
import { Button } from '@/components/ui';
import { useTr } from '@/i18n/client';

/** Opens the browser's print window, where "Save as PDF" is one of the printers. */
export function PrintNow() {
  const tr = useTr();
  useEffect(() => { void document.fonts.ready.then(() => window.print()); }, []);
  return <Button variant="primary" onClick={() => window.print()}>{tr('Print or save as PDF')}</Button>;
}
