// Every text a screen passes to tr(), every report name and every plain error message has a Gujarati entry (D-041).
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { gu } from '@/i18n/gu';
import { translator } from '@/i18n/translate';
import { REPORTS } from '@/server/services/reports';

const tr = translator(gu), known = (s: string) => !/[A-Za-z]{2}/.test(s) || Object.hasOwn(gu, s) || tr(s) !== s;
function texts() {
  const found: string[] = [];
  for (const f of readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((n) => /\.tsx?$/.test(n) && !/generated|i18n/.test(n))) {
    const visit = (n: ts.Node): void => {
      const call = ts.isCallExpression(n) ? n.expression.getText() : ts.isNewExpression(n) ? n.expression.getText() : '';
      const args = (n as ts.CallExpression).arguments;
      const add = (a?: ts.Node): void => { if (!a) return; if (ts.isStringLiteralLike(a)) found.push(a.text); else if (ts.isConditionalExpression(a)) { add(a.whenTrue); add(a.whenFalse); } };
      if (call === 'tr' || call === 'titled') add(args?.[0]);
      if (call === 'AppError') add(args?.[1]);
      ts.forEachChild(n, visit);
    };
    visit(ts.createSourceFile(f, readFileSync(`src/${f}`, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  }
  return found;
}

describe('Gujarati', () => {
  it('has every fixed screen text and error message', () => { const all = texts(); expect(all.length).toBeGreaterThan(700); expect([...new Set(all.filter((s) => !known(s)))]).toEqual([]); });
  it('has every report name', () => { expect(Object.values(REPORTS).flatMap((r) => [r.title, r.what, r.group]).filter((s) => !known(s))).toEqual([]); });
  it('keeps every changing part of a sentence', () => {
    const parts = (s: string) => [...new Set([...s.matchAll(/\{(\d)!?\}/g)].map((m) => m[1]))].sort().join();
    expect(Object.entries(gu).filter(([en, g]) => parts(en) !== parts(g)).map(([en]) => en)).toEqual([]);
  });
  it('translates finished sentences, with their unit, and leaves names and English mode alone', () => {
    expect(tr('12 PCS in stock')).toBe('12 નંગ સ્ટોકમાં');
    expect(tr('Bill INV/26-27/0001 is already cancelled.')).toBe('બિલ INV/26-27/0001 પહેલેથી રદ છે.');
    expect(tr('Asha Patel')).toBe('Asha Patel');
    expect(translator(null)('Save')).toBe('Save');
  });
});
