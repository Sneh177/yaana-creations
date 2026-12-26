'use client';
// Search and filters live in the address, so reload, Back and sharing work. Typing waits a moment before it asks the server.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Filter } from '../_lib/rules';

export function useFilters(path: string, filter: Filter) {
  const router = useRouter();
  const [text, setTextState] = useState(filter.text);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), latest = useRef(filter);
  useEffect(() => { // the address changed by a link or the Back button
    if (timer.current) return;
    latest.current = filter; setTextState(filter.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the values, not the object
  }, [filter.text, filter.category, filter.show]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const go = () => {
    timer.current = undefined;
    const f = latest.current, q = new URLSearchParams([['q', f.text.trim()], ['category', f.category], ['show', f.show === 'active' ? '' : f.show]].filter((e) => e[1]));
    router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
  };
  /** Changes some filters and starts again at page 1. */
  const setFilter = (f: Partial<Filter>, wait = 0) => {
    latest.current = { ...latest.current, ...f };
    if (f.text !== undefined) setTextState(f.text);
    clearTimeout(timer.current);
    if (wait) timer.current = setTimeout(go, wait); else go();
  };
  return { text, setText: (t: string) => setFilter({ text: t }, 250), setFilter };
}
