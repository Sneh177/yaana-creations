import { describe, expect, it } from 'vitest';
import type { Db } from '@/server/db';
import type { Actor } from '@/server/services/core';
import { connectWhatsapp, getWhatsappStatus, isWhatsappConnected, sendBillViaWhatsapp } from '@/server/services/whatsapp';

const actor: Actor = { id: 'u1', businessId: 'b-test-wa', role: 'ADMIN' };

describe('whatsapp auto-send service', () => {
  it('starts disconnected when no saved session exists', async () => {
    expect(isWhatsappConnected({} as Db, actor.businessId)).toBe(false);
    const status = await getWhatsappStatus({} as Db, actor.businessId);
    expect(status.status).toBe('disconnected');
    expect(status.qrDataUrl).toBeNull();
  });

  it('never connects where auto-send is switched off (Render)', async () => {
    process.env.WA_AUTO_SEND = 'off';
    try { expect((await connectWhatsapp({} as Db, actor.businessId)).status).toBe('disconnected'); } finally { delete process.env.WA_AUTO_SEND; }
  });

  it('rejects invalid mobile numbers without throwing', async () => {
    const res = await sendBillViaWhatsapp({} as Db, actor, 'inv-1', '12345', 'http://localhost:3000');
    expect(res).toEqual({ sent: false, reason: 'INVALID_PHONE' });
  });

  it('returns NOT_CONNECTED when WhatsApp is not linked', async () => {
    const res = await sendBillViaWhatsapp({} as Db, actor, 'inv-1', '9876543210', 'http://localhost:3000');
    expect(res).toEqual({ sent: false, reason: 'NOT_CONNECTED' });
  });
});
