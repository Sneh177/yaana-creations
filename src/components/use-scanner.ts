'use client';
import { useEffect, useEffectEvent, type RefObject } from 'react';

/** Changes a controlled input the way typing does, so React sees it. */
export function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** A scanner types a code within milliseconds and presses Enter, into whatever has the cursor. In the scan box (`box`) that is right. Anywhere else it would
 *  fill a money field or answer a question: the code is taken out again and given to `onScan`; while a window is open it is dropped. */
export function useScanner(box: RefObject<HTMLInputElement | null>, onScan: (code: string) => void) {
  const scanned = useEffectEvent(onScan);
  useEffect(() => {
    let code = '', first = 0, last = -1000, el: Element | null = null, before = '';
    const typed = (e: Element | null): e is HTMLInputElement | HTMLTextAreaElement => e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement;
    const down = (e: KeyboardEvent) => {
      const next = e.timeStamp - last < 200 && !e.repeat; last = e.timeStamp;
      if (e.key === 'Shift') return;
      if (e.key.length === 1) { if (!next || !code) { code = ''; first = e.timeStamp; el = document.activeElement; before = typed(el) ? el.value : ''; } code += e.key; return; }
      const got = e.key === 'Enter' && next && code.length >= 6 && e.timeStamp - first < code.length * 60 ? code : ''; code = ''; // nobody types that fast
      if (!got || document.activeElement === box.current) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (typed(el) && el.isConnected) setInput(el, before);
      if (!document.querySelector('dialog[open]')) setTimeout(() => { box.current?.focus(); setTimeout(() => scanned(got)); }); // leaving a field may save it: first that, then the scan
    };
    window.addEventListener('keydown', down, true); return () => window.removeEventListener('keydown', down, true);
  }, [box]);
}
