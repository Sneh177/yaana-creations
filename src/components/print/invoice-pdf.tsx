// The A4 bill as a PDF file (PRT-04). Same data and order as the A4 print page.
import path from 'node:path';
import { Document, Font, Image, Page, Path, renderToBuffer, StyleSheet, Svg, Text, View } from '@react-pdf/renderer';
import { toBuffer } from 'bwip-js/node';
import { amountInWords, percent, plainPaise, qty, rupees } from '@/lib/money';
import { fmtDate } from '@/lib/dates';
import type { PrintDoc } from '@/server/services/print';
import { HEART, isBill, isPaid, plainLatin, priceNote, totalRows, upiFor, upiText } from './document';
import { upiLink } from './upi';

// Self-hosted fonts, tried in this order for every letter. The rupee sign is only in the latin-ext file; Gujarati and Hindi come from Noto Sans.
const FAMILIES = { Plex: ['ibm-plex-sans', 'latin'], PlexExt: ['ibm-plex-sans', 'latin-ext'], Gujarati: ['noto-sans-gujarati', 'gujarati'], Hindi: ['noto-sans-devanagari', 'devanagari'] } as const;
const file = (font: string, set: string, weight: number) => path.join(process.cwd(), 'node_modules/@fontsource', font, 'files', `${font}-${set}-${weight}-normal.woff`);
for (const [family, [font, set]] of Object.entries(FAMILIES)) Font.register({ family, fonts: [400, 600].map((w) => ({ src: file(font, set, w), fontWeight: w })) });
Font.registerHyphenationCallback((w) => [w]);

const s = StyleSheet.create({
  page: { padding: 34, paddingBottom: 44, fontFamily: Object.keys(FAMILIES), fontSize: 9 }, body: { fontSize: 9, lineHeight: 1.35 }, row: { flexDirection: 'row', justifyContent: 'space-between' }, b: { fontWeight: 600 },
  right: { textAlign: 'right' }, h1: { lineHeight: 1.35, fontSize: 18, fontWeight: 600, color: '#493322' }, caps: { textTransform: 'uppercase', letterSpacing: 1.4 }, h2: { lineHeight: 1.35, fontSize: 14, fontWeight: 600, textAlign: 'right', color: '#865A2B' }, lab: { fontSize: 7.5, fontWeight: 600, marginTop: 6 },
  head: { borderTop: '0.8pt solid #493322', borderBottom: '0.8pt solid #493322', backgroundColor: '#FAF4EA', fontWeight: 600, fontSize: 8 }, line: { borderBottom: '0.4pt solid #999' }, cell: { paddingVertical: 5, paddingHorizontal: 2 },
  total: { borderTop: '0.8pt solid #000', borderBottom: '0.8pt solid #000', lineHeight: 1.35, fontSize: 14, fontWeight: 600, paddingVertical: 4, marginVertical: 3 },
  stamp: { alignSelf: 'flex-end', marginTop: 16, marginRight: 16, transform: 'rotate(-7deg)', border: '2pt solid #C62828', borderRadius: 4, color: '#C62828', fontSize: 20, lineHeight: 1.2, fontWeight: 600, letterSpacing: 3, paddingVertical: 3, paddingLeft: 12, paddingRight: 9 }, void: { border: '1.5pt solid #000', lineHeight: 1.35, fontSize: 18, fontWeight: 600, textAlign: 'center', padding: 4, marginTop: 8, letterSpacing: 3 },
});
type Col = { head: string; w: number | 'auto'; num?: boolean; of: (l: PrintDoc['lines'][number], i: number) => string };

function InvoicePdf({ d, qr }: { d: PrintDoc; qr: string | null }) {
  const cols: Col[] = [
    { head: '#', w: 18, of: (_, i) => String(i + 1) }, { head: 'Item', w: 'auto', of: (l) => l.name }, ...(d.isGst ? [{ head: 'HSN', w: 44, of: (l) => l.hsn || '—' } satisfies Col] : []),
    { head: 'Qty', w: 52, num: true, of: (l) => `${qty(l.qty)} ${l.unit}` }, { head: 'Price', w: 56, num: true, of: (l) => plainPaise(l.price) },
    ...(d.lines.some((l) => l.discount) ? [{ head: 'Discount', w: 52, num: true, of: (l) => plainPaise(l.discount) } satisfies Col] : []),
    ...(d.isGst ? [{ head: 'Taxable', w: 58, num: true, of: (l) => plainPaise(l.taxable) }, { head: 'GST', w: 30, num: true, of: (l) => percent(l.rate) }, { head: 'Tax', w: 50, num: true, of: (l) => plainPaise(l.cgst + l.sgst + l.igst) }] satisfies Col[] : []),
    { head: 'Amount', w: 62, num: true, of: (l) => plainPaise(l.total) },
  ];
  const cell = (c: Col) => [s.cell, c.w === 'auto' ? { flex: 1 } : { width: c.w }, c.num ? s.right : {}];
  const money = (label: string, amount: number, style = {}) => <View key={label} style={[s.row, { paddingVertical: 1 }, style]}><Text>{label}</Text><Text>{rupees(amount)}</Text></View>;
  const texts = (list: (string | false)[]) => list.filter(Boolean).map((t, i) => <Text key={i}>{t}</Text>);
  // react-pdf reads PNG and JPEG only
  const logo = d.shop.logo && /^data:image\/(png|jpe?g);/.test(d.shop.logo) ? d.shop.logo : null, p = d.party;
  return (
    <Document title={`${d.title} ${d.number}`} author={d.shop.name}><Page size="A4" style={s.page}>
      {/* the line height sits here, not on the page: react-pdf hides the page number otherwise */}
      <View style={s.body}>
      <View style={[s.row, { borderBottom: '1.6pt solid #9A6B35', paddingBottom: 12 }]}>
        <View style={{ flexDirection: 'row', gap: 10, flex: 1 }}>{logo && <Image src={logo} style={{ height: 84, maxWidth: 140, objectFit: 'contain', borderRadius: 11 }} />}
          <View style={{ flex: 1 }}><Text style={[s.h1, plainLatin(d.shop.name) ? s.caps : {}]}>{d.shop.name}</Text>{texts([d.shop.address, [d.shop.phone && `Phone ${d.shop.phone}`, d.shop.email].filter(Boolean).join(' · '), d.isGst && !!d.shop.gstin && `GSTIN ${d.shop.gstin}`, d.isGst && `State ${d.shop.state}`])}</View></View>
        <View style={{ width: 170 }}><Text style={s.h2}>{d.title}</Text><Text style={[s.right, s.b]}>{d.number}</Text><Text style={s.right}>{fmtDate(d.date)}</Text></View>
      </View>
      {d.cancelled && <Text style={s.void}>CANCELLED</Text>}
      <View style={[s.row, { marginVertical: 8 }]}>
        <View style={{ flex: 1 }}>{p && <><Text style={[s.lab, { marginTop: 0 }]}>{p.label}</Text><Text style={s.b}>{p.name}</Text>{texts([p.address, !!p.phone && `Phone ${p.phone}`, !!p.gstin && `GSTIN ${p.gstin}`, !!p.state && `State ${p.state}`])}</>}</View>
        <View>{d.isGst && !!d.placeOfSupply && <Text style={s.right}>Place of supply: {d.placeOfSupply}</Text>}</View>
      </View>
      <View>
      <View style={[s.head, { flexDirection: 'row' }]} fixed>{cols.map((c) => <Text key={c.head} style={cell(c)}>{c.head}</Text>)}</View>
      {d.lines.map((l, i) => <View key={i} wrap={false} style={[s.line, { flexDirection: 'row' }]}>{cols.map((c) => <Text key={c.head} style={cell(c)}>{c.of(l, i)}</Text>)}</View>)}
      </View>
      <View wrap={false} style={[s.row, { marginTop: 10, gap: 24 }]}>
        <View style={{ flex: 1 }}>
          <Text style={[s.lab, { marginTop: 0 }]}>Amount in words</Text><Text>{amountInWords(d.total)}</Text>{!!priceNote(d) && <Text>{priceNote(d)}{d.lines.some((l) => l.discount) && '. Discounts are shown before GST'}</Text>}
          {d.taxRows.length > 0 && <View style={{ marginTop: 8, fontSize: 7.5 }}>{[['HSN', 'GST', 'Taxable', ...(d.interState ? ['IGST'] : ['CGST', 'SGST'])], ...d.taxRows.map((r) => [r.hsn || '—', percent(r.rate), plainPaise(r.taxable), ...(d.interState ? [plainPaise(r.igst)] : [plainPaise(r.cgst), plainPaise(r.sgst)])])]
            .map((r, i) => <View key={i} style={[{ flexDirection: 'row' }, i ? s.line : s.head, { fontSize: 7.5 }]}>{r.map((c, j) => <Text key={j} style={[{ flex: 1, padding: 1.5 }, j > 1 ? s.right : {}]}>{c}</Text>)}</View>)}</View>}
          {!!d.notes && <Text style={{ marginTop: 6 }}>{d.notes}</Text>}
        </View>
        <View style={{ width: 200 }}>{totalRows(d).map((t) => money(t.label, t.amount))}{money('Total', d.total, s.total)}{d.settled.map((t) => money(t.label, t.amount))}{!!d.due && money('To pay', d.due, s.b)}{isPaid(d) && <Text style={s.stamp}>PAID</Text>}</View>
      </View>
      <View wrap={false} style={[s.row, { marginTop: 10, gap: 24 }]}>
        <View style={{ flex: 1 }}>{d.due !== null && !!d.shop.bank && <><Text style={s.lab}>Bank details</Text><Text>{d.shop.bank}</Text></>}{d.due !== null && !!d.shop.upiId && !qr && <Text>UPI: {d.shop.upiId}</Text>}
          {qr && <View style={{ marginTop: 4 }}><Image src={qr} style={{ width: 96, height: 96 }} /><Text style={{ fontSize: 8, fontWeight: 600 }}>{upiText(d, upiFor(d)!.amount)}</Text><Text style={{ fontSize: 8 }}>{d.shop.upiId}</Text></View>}
          {!!d.shop.footer && <><Text style={s.lab}>Terms</Text><Text>{d.shop.footer}</Text></>}</View>
        <View style={{ width: 200 }}><Text style={s.right}>For {d.shop.name}</Text><Text style={[s.right, { marginTop: 46 }]}>Authorised signature</Text></View>
      </View>
      {isBill(d) && !d.cancelled && <View wrap={false} style={{ alignItems: 'center', marginTop: 20 }}><Svg viewBox="0 0 24 24" style={{ width: 15, height: 15, marginBottom: 3 }}><Path d={HEART} fill="#9A6B35" /></Svg>
        <Text style={{ fontSize: 20, lineHeight: 1.25, fontWeight: 600, letterSpacing: 2.5, color: '#493322' }}>THANK YOU</Text><Text style={{ fontSize: 11 }}>for shopping with us</Text></View>}
      </View>
      <Text fixed style={{ position: 'absolute', bottom: 20, left: 34, right: 34, height: 12, fontSize: 7.5, textAlign: 'right' }} render={({ pageNumber, totalPages }) => `${d.number} · Page ${pageNumber} of ${totalPages}`} />
    </Page></Document>
  );
}

export async function invoicePdf(d: PrintDoc): Promise<Buffer> {
  const u = upiFor(d);
  const qr = u && `data:image/png;base64,${(await toBuffer({ bcid: 'qrcode', text: upiLink(u), scale: 6, padding: 8, backgroundcolor: 'FFFFFF' })).toString('base64')}`;
  return renderToBuffer(<InvoicePdf d={d} qr={qr} />);
}
export async function pdfResponse(d: PrintDoc) {
  return new Response(new Uint8Array(await invoicePdf(d)), { headers: {
    'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${d.number.replace(/[^\w-]+/g, '-')}.pdf"`, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow',
  } });
}
