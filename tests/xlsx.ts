// Reads our own Excel files back in tests: every row as plain values.
import { inflateRawSync } from 'node:zlib';

export function readXlsx(file: Uint8Array): string[][] {
  const b = Buffer.from(file), files: Record<string, string> = {};
  for (let at = 0; b.readUInt32LE(at) === 0x04034b50;) {
    const size = b.readUInt32LE(at + 18), n = b.readUInt16LE(at + 26), from = at + 30 + n;
    files[b.toString('utf8', at + 30, from)] = inflateRawSync(b.subarray(from, from + size)).toString('utf8'); at = from + size;
  }
  const plain = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return [...files['xl/worksheets/sheet1.xml']!.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map((r) => [...r[1]!.matchAll(/<c [^>]*?(?:\/>|>(.*?)<\/c>)/gs)].map((c) => plain((c[1] ?? '').replace(/<[^>]+>/g, ''))));
}
