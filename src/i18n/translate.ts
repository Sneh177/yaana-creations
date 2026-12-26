// The English text is its own key (D-041): tr('Save') looks up 'Save'. A key with {0}, {1} fits a finished sentence such as "3 items" or an error with
// an amount in it, so services keep writing plain English. {0!} in the Gujarati text also translates the part itself (a mode, a unit). A missing entry shows the English text.
export type Lang = 'en' | 'gu';
export const LANG_COOKIE = 'yc_lang';
export const isLang = (s: string | undefined): s is Lang => s === 'en' || s === 'gu';
export type Dict = Record<string, string>;
export type Tr = (text: string) => string;

const same: Tr = (s) => s;
const made = new WeakMap<Dict, Tr>();
export function translator(dict: Dict | null): Tr {
  if (!dict) return same;
  let tr = made.get(dict);
  if (!tr) {
    // the most exact sentence first
    const patterns = Object.keys(dict).filter((k) => /\{\d\}/.test(k)).sort((a, b) => b.replace(/\{\d\}/g, '').length - a.replace(/\{\d\}/g, '').length)
      .map((k) => ({ re: new RegExp(`^${k.split(/\{\d\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)')}$`, 's'), to: dict[k]! }));
    tr = (s) => {
      if (Object.hasOwn(dict, s)) return dict[s]!;
      if (!/[a-z]/i.test(s)) return s;
      for (const p of patterns) { const m = p.re.exec(s); if (m) return p.to.replace(/\{(\d)(!?)\}/g, (_, n: string, word: string) => { const x = m[Number(n) + 1] ?? ''; return word ? dict[x] ?? x : x; }); }
      return s;
    };
    made.set(dict, tr);
  }
  return tr;
}
