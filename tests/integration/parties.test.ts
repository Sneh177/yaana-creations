// Customers and suppliers (PTY-01..04): who may change what, opening balance, statement = balance, shops kept apart.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, dayStart, ymd } from '@/lib/dates';
import { inTx, type Actor } from '@/server/services/core';
import { partyBalances, postJournal, reverseJournal } from '@/server/services/ledger';
import { postPayment } from '@/server/services/money-in-out';
import { reconcile } from '@/server/services/catalog';
import { balanceWords, getParty, listParties, partyDocs, partySchema, partyStatement, saveParty, setPartyActive } from '@/server/services/parties';
import { makeBusiness, testDb, wipe } from '../helpers';

const db = testDb(); let b = '', admin: Actor, staff: Actor;
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id;
  const user = async (n: string, role: 'ADMIN' | 'STAFF') => ({ id: (await db.user.create({ data: { businessId: b, username: n, name: n, role, passwordHash: 'x' } })).id, businessId: b, role });
  admin = await user('boss', 'ADMIN'); staff = await user('till', 'STAFF');
});
afterAll(() => db.$disconnect());

const GSTIN = '27AAPFU0939F1ZV';
type Raw = Parameters<typeof partySchema.parse>[0] & object;
const raw = (o: object = {}) => ({ kind: 'CUSTOMER', name: 'Asha', phone: '', gstin: '', stateCode: '', address: '', openingBalance: '', ...o }) as Raw;
const save = (who: Actor, o: object = {}) => saveParty(db, who, partySchema.parse(raw(o)));
const wrong = (o: object) => partySchema.safeParse(raw(o)).error?.issues.map((i) => i.path[0]);
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e as { code: string }).code);

describe('adding and editing', () => {
  it('checks and tidies what was typed', () => {
    expect(partySchema.parse(raw({ phone: '+91 98250-12345', gstin: ` ${GSTIN.toLowerCase()} ` }))).toMatchObject({ phone: '9825012345', gstin: GSTIN });
    expect(partySchema.parse(raw({ phone: '098250 12345' })).phone).toBe('9825012345');
    expect(partySchema.parse(raw({ openingBalance: '-1,250.50' })).openingBalance).toBe(-125_050);
    expect([wrong({ name: ' ' }), wrong({ phone: '12345' }), wrong({ gstin: '27AAPFU0939F1ZA' }), wrong({ stateCode: '99' }), wrong({ openingBalance: '99,50' })]).toEqual([['name'], ['phone'], ['gstin'], ['stateCode'], ['openingBalance']]);
  });
  it('the state comes from the GSTIN', async () => {
    const { id } = await save(admin, { gstin: GSTIN, stateCode: '24' });
    expect(await getParty(db, b, 'CUSTOMER', id)).toMatchObject({ gstin: GSTIN, stateCode: '27' });
  });
  it('a phone is used once per kind, also with two saves at once', async () => {
    const r = await Promise.all([1, 2, 3].map((n) => code(save(admin, { name: `N${n}`, phone: '9825012345' }))));
    expect(r.sort()).toEqual(['CONFLICT', 'CONFLICT', 'OK']);
    expect(await code(save(admin, { kind: 'SUPPLIER', phone: '9825012345' }))).toBe('OK');
    await expect(save(admin, { phone: '9825012345' })).rejects.toMatchObject({ fieldErrors: { phone: expect.stringContaining('already used') } });
    await save(admin, { name: 'No phone 1' }); await save(admin, { name: 'No phone 2' });
    expect(await db.auditLog.count()).toBe(4); // refused saves leave no trace
  });
  it('staff add customers and edit contact details only', async () => {
    const { id } = await save(staff, { gstin: GSTIN, phone: '9825012345' });
    expect(await code(save(staff, { id, name: 'Asha B', gstin: GSTIN, phone: '9825000000', groupInviteOk: true }))).toBe('OK');
    expect(await code(save(staff, { id, gstin: '' }))).toBe('NOT_ALLOWED');
    expect(await code(save(staff, { openingBalance: '10' }))).toBe('NOT_ALLOWED');
    expect(await code(save(staff, { kind: 'SUPPLIER' }))).toBe('NOT_ALLOWED');
    expect(await code(setPartyActive(db, staff, { id, active: false }))).toBe('NOT_ALLOWED');
    expect(await getParty(db, b, 'CUSTOMER', id)).toMatchObject({ name: 'Asha B', gstin: GSTIN, phone: '9825000000', groupInviteOk: true, active: true });
    await save(staff, { id, name: 'Asha B', gstin: GSTIN, phone: '9825000000' });
    expect((await getParty(db, b, 'CUSTOMER', id))!.groupInviteOk).toBe(true); // left out = unchanged
    expect(await db.auditLog.count({ where: { action: 'party.update' } })).toBe(1); // nothing changed the second time
  });
  it('another shop cannot see or change it, and the kind must match', async () => {
    const { id } = await save(admin, { openingBalance: '100' }), other: Actor = { ...admin, businessId: (await makeBusiness(db)).id };
    expect([await code(save(other, { id })), await code(setPartyActive(db, other, { id, active: false })), await code(save(admin, { id, kind: 'SUPPLIER' }))]).toEqual(['NOT_FOUND', 'NOT_FOUND', 'NOT_FOUND']);
    expect(await getParty(db, other.businessId, 'CUSTOMER', id)).toBeNull(); expect(await getParty(db, b, 'SUPPLIER', id)).toBeNull(); expect(await getParty(db, b, 'CUSTOMER', 'x')).toBeNull();
    expect((await listParties(db, other.businessId, 'CUSTOMER', {})).total).toBe(0);
    expect((await partyStatement(db, other.businessId, { id, kind: 'CUSTOMER' }, '2020-01-01', ymd())).rows).toEqual([]);
  });
});

describe('opening balance, lists and statement', () => {
  it('opening balance posts once, only when adding; customer owes us, we owe the supplier', async () => {
    const c = await save(admin, { openingBalance: '500' }), s = await save(admin, { kind: 'SUPPLIER', openingBalance: '700' }), a = await save(admin, { name: 'Advance', openingBalance: '-50' });
    expect(Object.fromEntries(await partyBalances(db, b, 'CUSTOMER'))).toEqual({ [c.id]: 50_000, [a.id]: -5000 });
    expect((await partyBalances(db, b, 'SUPPLIER')).get(s.id)).toBe(70_000);
    expect(await code(save(admin, { id: c.id, openingBalance: '900' }))).toBe('VALIDATION'); expect(await code(save(admin, { id: c.id, openingBalance: '500' }))).toBe('OK');
    expect(await db.journal.count({ where: { source: 'OPENING_BALANCE' } })).toBe(3);
    expect([balanceWords('CUSTOMER', 1), balanceWords('CUSTOMER', -1), balanceWords('SUPPLIER', 1), balanceWords('SUPPLIER', -1), balanceWords('CUSTOMER', 0)]).toEqual(['They owe us', 'We owe them', 'We owe them', 'They owe us', 'Settled']);
    expect(await reconcile(db, b)).toEqual([]);
  });
  it('searches, filters and pages', async () => {
    for (let i = 0; i < 27; i++) await save(admin, { name: `Cust ${String(i).padStart(2, '0')}`, phone: `98250000${String(i).padStart(2, '0')}`, openingBalance: i === 3 ? '20' : i === 4 ? '-5' : '' });
    const list = (f: object) => listParties(db, b, 'CUSTOMER', f);
    const p2 = await list({ page: 2 }); expect([p2.total, p2.rows.map((r) => r.name), p2.owed, p2.advance]).toEqual([27, ['Cust 25', 'Cust 26'], 2000, 500]);
    expect((await list({ text: 'cUST 07' })).rows[0]).toMatchObject({ name: 'Cust 07', balance: 0 }); expect((await list({ text: '0000-11' })).rows.map((r) => r.name)).toEqual(['Cust 11']);
    expect((await list({ show: 'due' })).rows.map((r) => r.balance)).toEqual([2000, -500]);
    await setPartyActive(db, admin, { id: p2.rows[0]!.id, active: false });
    expect((await list({})).total).toBe(26); expect((await list({ show: 'inactive' })).rows.map((r) => r.name)).toEqual(['Cust 25']);
  });
  it('the statement runs exactly to the balance, with reversals and an earlier start', async () => {
    const { id } = await save(admin, { openingBalance: '100' }), who = { id, kind: 'CUSTOMER' as const }, today = ymd();
    const bill = async (seq: number, rupees: number, date: Date) => {
      const inv = await db.invoice.create({ data: { businessId: b, status: 'FINAL', number: `INV/${seq}`, seq, fyCode: '2627', isGst: false, date, partyId: id, pricesIncludeTax: true, grandTotal: rupees, clientRequestId: uuid(), createdById: admin.id } });
      await inTx(db, (tx) => postJournal(tx, { businessId: b, date, source: 'INVOICE', sourceId: inv.id, entries: [{ account: 'AR', partyId: id, amount: rupees * 100 }, { account: 'SALES', amount: -rupees * 100 }] })); return inv.id;
    };
    await bill(1, 40, dayStart(addDays(today, -30))); const x = await bill(2, 60, dayStart(addDays(today, -5))); const y = await bill(3, 25, new Date());
    await inTx(db, (tx) => reverseJournal(tx, b, 'INVOICE', x));
    await inTx(db, (tx) => postPayment(tx, admin, { direction: 'IN', side: 'CUSTOMER', partyId: id, date: new Date(), amount: 2500, mode: 'UPI', reference: 'R1', clientRequestId: uuid(), allocations: [{ invoiceId: y, amount: 2500 }] }));
    const balance = (await getParty(db, b, 'CUSTOMER', id))!.balance; expect(balance).toBe(14_000);
    for (const from of ['2020-01-01', addDays(today, -10), today]) {
      const s = await partyStatement(db, b, who, from, today);
      expect(s.closing).toBe(balance); expect(s.opening + s.up - s.down).toBe(balance); expect(s.rows.at(-1)!.balance).toBe(balance);
    }
    const s = await partyStatement(db, b, who, addDays(today, -10), today);
    expect(s.opening).toBe(4000); expect(s.rows.map((r) => r.text)).toEqual(['Bill INV/2', 'Bill INV/2 (cancelled)', 'Opening balance', 'Bill INV/3', 'Payment received · UPI · R1']);
    const bills = await partyDocs(db, b, who, 'bills'); expect(bills.rows.map((r) => [r.number, r.due])).toEqual([['INV/3', 0], ['INV/2', 6000], ['INV/1', 4000]]);
    expect((await partyDocs(db, b, who, 'payments')).rows).toMatchObject([{ number: 'Received', total: 2500, note: 'UPI · R1' }]);
    expect((await partyDocs(db, b, who, 'returns')).total).toBe(0);
    expect(await reconcile(db, b)).toEqual([]);
  });
  it('a supplier statement runs the other way round', async () => {
    const { id } = await save(admin, { kind: 'SUPPLIER', openingBalance: '700' });
    await inTx(db, (tx) => postPayment(tx, admin, { direction: 'OUT', side: 'SUPPLIER', partyId: id, date: new Date(), amount: 20_000, mode: 'CASH', clientRequestId: uuid() }));
    const s = await partyStatement(db, b, { id, kind: 'SUPPLIER' }, ymd(), ymd());
    expect(s.rows.map((r) => [r.up, r.down, r.balance])).toEqual([[70_000, 0, 70_000], [0, 20_000, 50_000]]); expect(await reconcile(db, b)).toEqual([]);
    for (const tab of ['bills', 'returns'] as const) expect((await partyDocs(db, b, { id, kind: 'SUPPLIER' }, tab)).total).toBe(0);
  });
});
