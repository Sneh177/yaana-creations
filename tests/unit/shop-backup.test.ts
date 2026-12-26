import { describe, expect, it } from 'vitest';
import { backupWarning } from '@/server/services/backup-status';
// @ts-expect-error plain script without types
import { oldOnes } from '../../scripts/shop-backup.mjs';

describe('shop laptop backup', () => {
  it('keeps two full days, then one a day for 60 days, and never touches other files', () => {
    const day = (i: number) => new Date(Date.UTC(2026, 11, 26) - i * 86_400_000).toISOString().slice(0, 10);
    const all = Array.from({ length: 70 }, (_, i) => ['10-00', '18-00'].map((t) => `yaana-auto-${day(i)}_${t}.dump`)).flat();
    const gone = new Set<string>(oldOnes([...all, 'yaana-2020-01-01-10-00-00.dump', 'status.json']));
    const kept = all.filter((n) => !gone.has(n));
    expect(kept.slice(0, 4)).toEqual(all.slice(0, 4)); expect(kept).toHaveLength(4 + 58); expect(kept.slice(4).every((n) => n.includes('18-00'))).toBe(true);
    expect([...gone].every((n) => all.includes(n))).toBe(true);
  });
  it('warns when a backup is missing, late, or only on the laptop', () => {
    const now = Date.parse('2026-12-26T12:00:00Z'), ok = '2026-12-26T11:00:00Z', late = '2026-12-26T08:00:00Z';
    expect(backupWarning({ savedAt: ok, copiedAt: ok, copy: true }, now)).toBeNull();
    expect(backupWarning(null, now)).toContain('not working'); expect(backupWarning({ savedAt: late, copiedAt: late, copy: true }, now)).toContain('not working');
    expect(backupWarning({ savedAt: ok, copy: false }, now)).toContain('only on this laptop'); expect(backupWarning({ savedAt: ok, copiedAt: late, copy: true }, now)).toContain('Google Drive is open');
  });
});
