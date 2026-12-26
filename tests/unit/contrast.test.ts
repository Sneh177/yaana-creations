import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// WCAG 2.x contrast ratio from the design tokens in globals.css
const css = readFileSync('src/app/globals.css', 'utf8');
const token = (name: string) => css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`))![1]!;
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

describe('focus ring contrast on the sidebar (H8)', () => {
  it('the dark sidebar uses the muted-gold ring, which passes 3:1 (the brand ring did not)', () => {
    expect(ratio(token('brand-500'), token('brand-900'))).toBeLessThan(3);
    expect(ratio(token('brand-300'), token('brand-900'))).toBeGreaterThanOrEqual(3);
    expect(css).toMatch(/\.on-dark :focus-visible\s*\{\s*outline-color: var\(--color-brand-300\)/);
  });
});
