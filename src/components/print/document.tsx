// The printed document: bill, credit note, debit note and payment receipt, on A4 or a thermal roll. Shows stored figures only.
import type { ReactNode } from 'react';
import { amountInWords, percent, plainPaise, qty, rupees } from '@/lib/money';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import type { PrintDoc, PrintParty, PrintReceipt, PrintShop } from '@/server/services/print';
import { printCss, type Format } from './styles';
import { upiQrSrc } from './upi';

/** Amounts under the items, in the order they add up. Shared by A4, thermal and PDF. */
export function totalRows(d: PrintDoc): { label: string; amount: number }[] {
  return [
    ...(d.discount || d.isGst ? [{ label: d.isGst ? 'Subtotal without GST' : 'Subtotal', amount: d.subTotal }] : []),
    ...(d.discount ? [{ label: 'Discount', amount: -d.discount }] : []),
    ...(d.discount && d.isGst ? [{ label: 'Taxable value', amount: d.taxable }] : []),
    ...(!d.isGst ? [] : d.interState ? [{ label: 'IGST', amount: d.igst }] : [{ label: 'CGST', amount: d.cgst }, { label: 'SGST', amount: d.sgst }]),
    ...(d.roundOff ? [{ label: 'Round off', amount: d.roundOff }] : []),
  ];
}
export const priceNote = (d: PrintDoc) => (d.isGst && d.pricesIncludeTax !== null ? (d.pricesIncludeTax ? 'Prices include GST' : 'GST is added to the prices') : '');
export const isBill = (d: PrintDoc) => d.title === 'Bill' || d.title === 'Tax Invoice';
export const isPaid = (d: PrintDoc) => isBill(d) && d.due === 0 && d.settled.some((t) => t.label.startsWith('Paid'));
/** Money taken by UPI on this bill. After a return the bill no longer says how it was paid, and this is 0. */
const byUpi = (d: PrintDoc) => d.settled.find((t) => t.label === 'Paid by UPI')?.amount ?? 0;
/** The UPI code always holds an amount: what is due, or on a bill settled by UPI that payment (owner, 2026-12-26: customers pay from the printed bill). */
export const upiFor = (d: PrintDoc) => { const amount = d.due || (isPaid(d) ? byUpi(d) : 0); return d.shop.upiId.trim() && d.due !== null && amount > 0 ? { upiId: d.shop.upiId, name: d.shop.name, amount, note: d.number } : null; };
export const upiText = (d: PrintDoc, amount: number) => (d.due ? `Scan to pay ${rupees(amount)} by UPI` : `UPI payment of ${rupees(amount)}`);
/** The same bill as it is handed over before the customer scans: the UPI money is still to pay, so no PAID stamp. */
export const beforeUpi = (d: PrintDoc): PrintDoc => (d.due === null || !byUpi(d) ? d : { ...d, due: d.due + byUpi(d), settled: d.settled.filter((t) => t.label !== 'Paid by UPI') });
/** Wide capitals suit English only: joined letters in Gujarati and Hindi must stay together. */
export const plainLatin = (s: string) => /^[\x20-\x7e’]*$/.test(s);
export const HEART = 'M12 21S3 14.6 3 8.6C3 5.5 5.4 3.5 7.9 3.5c1.7 0 3.2.9 4.1 2.4.9-1.5 2.4-2.4 4.1-2.4 2.5 0 4.9 2 4.9 5.1C21 14.6 12 21 12 21z';

const Row = ({ label, children, className = '' }: { label: ReactNode; children: ReactNode; className?: string }) => <div className={`row ${className}`}><span>{label}</span><span>{children}</span></div>;
// eslint-disable-next-line @next/next/no-img-element -- a data: address from the database
const Logo = ({ shop }: { shop: PrintShop }) => (shop.logo ? <img src={shop.logo} alt="" className="logo" /> : null);
// eslint-disable-next-line @next/next/no-img-element -- generated here
const Qr = ({ doc }: { doc: PrintDoc }) => { const u = upiFor(doc); return u && <div className="keep"><img className="qr" src={upiQrSrc(u)} alt={`UPI code to pay ${rupees(u.amount)}`} /><p className="sub c"><b>{upiText(doc, u.amount)}</b></p><p className="sub c">{u.upiId}</p></div>; };
const ShopName = ({ name }: { name: string }) => <h1 className={plainLatin(name) ? 'caps' : ''}>{name}</h1>;
const Stamp = () => <p className="stamp">PAID</p>;
const Thanks = ({ d }: { d: PrintDoc }) => isBill(d) && !d.cancelled && <div className="thanks keep"><svg viewBox="0 0 24 24" aria-hidden><path d={HEART} /></svg><p className="big">THANK YOU</p><p>for shopping with us</p></div>;
const Void = () => <p className="void">CANCELLED</p>;
const Lines = ({ items }: { items: (string | false)[] }) => <>{items.filter(Boolean).map((t, i) => <p key={i} className="pre">{t}</p>)}</>;
const shopLines = (s: PrintShop, gst: boolean) => [s.address, [s.phone && `Phone ${s.phone}`, s.email].filter(Boolean).join(' · '), gst && !!s.gstin && `GSTIN ${s.gstin}`];
const partyLines = (p: PrintParty) => [p.address, !!p.phone && `Phone ${p.phone}`, !!p.gstin && `GSTIN ${p.gstin}`, !!p.state && `State ${p.state}`];

export function PrintDocument({ doc, format }: { doc: PrintDoc; format: Format }) {
  return <article className="pd" aria-label={`${doc.title} ${doc.number}`}><style>{printCss(format)}</style>{format === 'A4' ? <A4 d={doc} /> : <Thermal d={doc} />}</article>;
}

function Thermal({ d }: { d: PrintDoc }) {
  return (
    <>
      <div className="c"><Logo shop={d.shop} /><ShopName name={d.shop.name} /><Lines items={shopLines(d.shop, d.isGst)} /><h2>{d.title}</h2></div>
      {d.cancelled && <Void />}
      <div className="cut" />
      <div className="stamped">{isPaid(d) && <Stamp />}
      <Row label="Bill no.">{d.number}</Row><Row label="Date">{fmtDateTime(d.date)}</Row>
      {d.against && <Row className="words" label={d.against.label}>{d.against.number}</Row>}
      {d.party && <><Row className="words" label={d.party.label}>{d.party.name || d.party.phone}</Row>{d.party.name && d.party.name !== d.party.phone && d.party.phone && <Row label="Mobile">{d.party.phone}</Row>}{d.party.address && <Row className="words" label="Address">{d.party.address}</Row>}{d.party.gstin && <Row label="GSTIN">{d.party.gstin}</Row>}</>}
      {d.isGst && d.placeOfSupply && <Row className="words" label="Place of supply">{d.placeOfSupply}</Row>}
      <div className="cut" />
      <div className="cols heads"><span>ITEM</span><span>QTY</span><span>AMOUNT</span></div>
      {d.lines.map((l, i) => (
        <div key={i} className="item keep"><div className="cols"><span>{l.name}</span><span>{qty(l.qty)}</span><span>{plainPaise(l.total)}</span></div>
          <p className="sub">{plainPaise(l.price)} / {l.unit}</p>
          {(l.discount > 0 || (d.isGst && (l.hsn || l.rate > 0))) && <p className="sub">{[l.discount > 0 && `Discount ${plainPaise(l.discount)}${d.isGst ? ' before GST' : ''}`, d.isGst && l.hsn && `HSN ${l.hsn}`, d.isGst && `GST ${percent(l.rate)}`].filter(Boolean).join(' · ')}</p>}
        </div>
      ))}
      <div className="cut" />
      {totalRows(d).map((t) => <Row key={t.label} label={t.label}>{rupees(t.amount)}</Row>)}
      <Row label="TOTAL" className="total big">{rupees(d.total)}</Row>
      {d.settled.map((t) => <Row key={t.label} label={t.label}>{rupees(t.amount)}</Row>)}
      {!!d.due && <Row label="To pay" className="big">{rupees(d.due)}</Row>}
      </div>
      {d.taxRows.length > 0 && <><div className="cut" /><TaxTable d={d} /></>}
      {d.reason && <p>Reason: {d.reason}</p>}{d.notes && <p className="pre">{d.notes}</p>}
      {priceNote(d) && <p className="sub c">{priceNote(d)}</p>}
      <Qr doc={d} />
      <Thanks d={d} />
      {d.shop.footer && <p className="c pre">{d.shop.footer}</p>}
    </>
  );
}

function TaxTable({ d }: { d: PrintDoc }) {
  const hsn = d.taxRows.some((r) => r.hsn);
  return (
    <table className="taxes" aria-label="GST breakup"><thead><tr>{hsn && <th>HSN</th>}<th>GST</th><th className="n">Taxable</th>{d.interState ? <th className="n">IGST</th> : <><th className="n">CGST</th><th className="n">SGST</th></>}</tr></thead>
      <tbody>{d.taxRows.map((r) => <tr key={`${r.hsn}|${r.rate}`}>{hsn && <td>{r.hsn || '—'}</td>}<td>{percent(r.rate)}</td><td className="n">{plainPaise(r.taxable)}</td>{d.interState ? <td className="n">{plainPaise(r.igst)}</td> : <><td className="n">{plainPaise(r.cgst)}</td><td className="n">{plainPaise(r.sgst)}</td></>}</tr>)}</tbody></table>
  );
}

function A4({ d }: { d: PrintDoc }) {
  const discount = d.lines.some((l) => l.discount > 0);
  return (
    <>
      <header className="head">
        <div className="shop"><Logo shop={d.shop} /><div><ShopName name={d.shop.name} /><Lines items={[...shopLines(d.shop, d.isGst), d.isGst && `State ${d.shop.state}`]} /></div></div>
        <div className="meta"><h2>{d.title}</h2><p><b>{d.number}</b></p><p>{fmtDate(d.date)}</p></div>
      </header>
      {d.cancelled && <Void />}
      <div className="two">
        <div>{d.party && <><p className="lab">{d.party.label}</p><p><b>{d.party.name}</b></p><Lines items={partyLines(d.party)} /></>}</div>
        <div className="meta">{d.isGst && d.placeOfSupply && <p>Place of supply: {d.placeOfSupply}</p>}{d.against && <p>{d.against.label} {d.against.number}, {fmtDate(d.against.date)}</p>}{d.reason && <p>Reason: {d.reason}</p>}</div>
      </div>
      <table aria-label="Items">
        <thead><tr><th>#</th><th>Item</th>{d.isGst && <th>HSN</th>}<th className="n">Qty</th><th className="n">Price</th>{discount && <th className="n">Discount</th>}{d.isGst && <><th className="n">Taxable</th><th className="n">GST</th><th className="n">Tax</th></>}<th className="n">Amount</th></tr></thead>
        <tbody>{d.lines.map((l, i) => (
          <tr key={i}><td>{i + 1}</td><td>{l.name}</td>{d.isGst && <td style={{ whiteSpace: 'nowrap' }}>{l.hsn || '—'}</td>}<td className="n">{qty(l.qty)} {l.unit}</td><td className="n">{plainPaise(l.price)}</td>{discount && <td className="n">{plainPaise(l.discount)}</td>}
            {d.isGst && <><td className="n">{plainPaise(l.taxable)}</td><td className="n">{percent(l.rate)}</td><td className="n">{plainPaise(l.cgst + l.sgst + l.igst)}</td></>}<td className="n">{plainPaise(l.total)}</td></tr>
        ))}</tbody>
      </table>
      <div className="foot keep">
        <div><p className="lab">Amount in words</p><p>{amountInWords(d.total)}</p>{priceNote(d) && <p>{priceNote(d)}{discount && '. Discounts are shown before GST'}</p>}{d.taxRows.length > 0 && <TaxTable d={d} />}{d.notes && <p className="sec pre">{d.notes}</p>}</div>
        <div>{totalRows(d).map((t) => <Row key={t.label} label={t.label}>{rupees(t.amount)}</Row>)}<Row label="Total" className="total big">{rupees(d.total)}</Row>
          {d.settled.map((t) => <Row key={t.label} label={t.label}>{rupees(t.amount)}</Row>)}{!!d.due && <Row label="To pay" className="big">{rupees(d.due)}</Row>}{isPaid(d) && <Stamp />}</div>
      </div>
      <div className="foot keep">
        <div>{d.due !== null && d.shop.bank && <><p className="lab">Bank details</p><p className="pre">{d.shop.bank}</p></>}{d.due !== null && d.shop.upiId && !upiFor(d) && <p>UPI: {d.shop.upiId}</p>}<Qr doc={d} />{d.shop.footer && <div className="sec"><p className="lab">Terms</p><p className="pre">{d.shop.footer}</p></div>}</div>
        <div><p className="meta">For {d.shop.name}</p><p className="sign">Authorised signature</p></div>
      </div>
      <Thanks d={d} />
    </>
  );
}

export function PrintReceiptDocument({ doc: r, format }: { doc: PrintReceipt; format: Format }) {
  const a4 = format === 'A4', from = r.received ? 'Received from' : 'Paid to';
  return (
    <article className="pd" aria-label={r.title}><style>{printCss(format)}</style>
      <div className={a4 ? 'head' : 'c'}><div className={a4 ? 'shop' : ''}><Logo shop={r.shop} /><div><ShopName name={r.shop.name} /><Lines items={shopLines(r.shop, true)} /></div></div><h2>{r.title}</h2></div>
      {r.cancelled && <Void />}
      <div className={a4 ? 'sec' : 'cut'} />
      <Row label="Date">{fmtDateTime(r.date)}</Row>
      {r.party && <Row className="words" label={from}>{r.party.name}</Row>}{r.party?.phone && <Row label="Phone">{r.party.phone}</Row>}
      <Row label="Mode">{r.mode}</Row>{r.reference && <Row className="words" label="Reference">{r.reference}</Row>}
      {r.bills.map((b, i) => <Row key={i} label={`For ${b.number}`}>{rupees(b.amount)}</Row>)}
      <Row label={r.received ? 'Amount received' : 'Amount paid'} className="total big">{rupees(r.amount)}</Row>
      <p>{amountInWords(r.amount)}</p>
      <p className="sign" style={{ textAlign: 'right', paddingTop: '14mm' }}>For {r.shop.name}</p>
    </article>
  );
}
