import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('setup / recovery pages (H9)', () => {
  it('never read the code from the URL: no searchParams in the pages, the code comes from the form body', () => {
    for (const f of ['src/app/(auth)/setup/page.tsx', 'src/app/(auth)/recover/page.tsx', 'src/app/(auth)/setup/actions.ts', 'src/app/(auth)/recover/actions.ts']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/searchParams/);
    }
    for (const f of ['src/app/(auth)/setup/actions.ts', 'src/app/(auth)/recover/actions.ts']) {
      expect(readFileSync(f, 'utf8'), f).toMatch(/form\.get\(k\)/);
    }
  });
});
