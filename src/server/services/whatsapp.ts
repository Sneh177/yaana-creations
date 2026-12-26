import 'server-only';
import makeWASocket, {
  Browsers,
  BufferJSON,
  DisconnectReason,
  fetchLatestBaileysVersion,
  initAuthCreds,
  makeCacheableSignalKeyStore,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
  type WASocket,
} from '@whiskeysockets/baileys';
import { toBuffer } from 'bwip-js/node';
import { invoicePdf } from '@/components/print/invoice-pdf';
import { shareText, waNumber } from '@/components/print/whatsapp';
import type { Db } from '@/server/db';
import type { Actor } from './core';
import { printableInvoice } from './print';
import { shareInvoice } from './share';

export type WaStatus = 'disconnected' | 'connecting' | 'qr' | 'connected';

export interface WaStateView {
  status: WaStatus;
  qrDataUrl: string | null;
  phone: string | null;
  lastError: string | null;
}

interface WaSession {
  status: WaStatus;
  qrDataUrl: string | null;
  phone: string | null;
  lastError: string | null;
  sock: WASocket | null;
  manualClose: boolean;
  connecting: Promise<void> | null;
  queue: Promise<void>;
  lastSentAt: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
}

const MIN_SEND_GAP_MS = 2500;

// Minimal pino-compatible silent logger so Baileys needs no extra logging package.
const SILENT_LOGGER = {
  level: 'silent',
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
  child: () => SILENT_LOGGER,
};

const g = globalThis as typeof globalThis & { __yaanaWa?: Map<string, WaSession> };
const sessions = g.__yaanaWa ?? (g.__yaanaWa = new Map<string, WaSession>());

async function hasSavedCreds(db: Db, businessId: string): Promise<boolean> {
  if (!db?.baileysAuth) return false;
  try {
    const row = await db.baileysAuth.findUnique({ where: { businessId_key: { businessId, key: 'creds' } }, select: { key: true } });
    return row !== null;
  } catch {
    return false;
  }
}

async function clearSavedCreds(db: Db, businessId: string) {
  if (!db?.baileysAuth) return;
  try {
    await db.baileysAuth.deleteMany({ where: { businessId } });
  } catch { /* ignore cleanup errors */ }
}

async function useDbAuthState(db: Db, businessId: string): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
  const read = async (key: string) => {
    const row = await db.baileysAuth.findUnique({ where: { businessId_key: { businessId, key } }, select: { data: true } });
    return row ? JSON.parse(row.data, BufferJSON.reviver) : null;
  };
  const write = async (key: string, value: unknown) => {
    const data = JSON.stringify(value, BufferJSON.replacer);
    await db.baileysAuth.upsert({
      where: { businessId_key: { businessId, key } },
      update: { data },
      create: { businessId, key, data },
    });
  };
  const remove = async (key: string) => {
    await db.baileysAuth.deleteMany({ where: { businessId, key } });
  };

  const creds: AuthenticationCreds = (await read('creds')) ?? initAuthCreds();
  const state: AuthenticationState = {
    creds,
    keys: makeCacheableSignalKeyStore({
      get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
        const out: { [id: string]: SignalDataTypeMap[T] } = {};
        if (!ids.length) return out;
        const keys = ids.map((id) => `${type}-${id}`);
        const rows = await db.baileysAuth.findMany({ where: { businessId, key: { in: keys } }, select: { key: true, data: true } });
        const prefixLen = `${type}-`.length;
        for (const r of rows) {
          const id = r.key.slice(prefixLen);
          out[id] = JSON.parse(r.data, BufferJSON.reviver);
        }
        return out;
      },
      set: async (data) => {
        const ops: Promise<unknown>[] = [];
        for (const [category, entries] of Object.entries(data)) {
          if (!entries) continue;
          for (const [id, val] of Object.entries(entries)) {
            const key = `${category}-${id}`;
            ops.push(val ? write(key, val) : remove(key));
          }
        }
        await Promise.all(ops);
      },
    }, SILENT_LOGGER as never),
  };

  return { state, saveCreds: () => write('creds', state.creds) };
}

function getSession(businessId: string): WaSession {
  let s = sessions.get(businessId);
  if (!s) {
    s = { status: 'disconnected', qrDataUrl: null, phone: null, lastError: null, sock: null, manualClose: false, connecting: null, queue: Promise.resolve(), lastSentAt: 0, reconnectTimer: null };
    sessions.set(businessId, s);
  }
  return s;
}

function formatJidPhone(jid?: string | null): string | null {
  if (!jid) return null;
  const digits = jid.split('@')[0]?.split(':')[0]?.replace(/\D/g, '') ?? '';
  if (!digits) return null;
  return digits.length === 12 && digits.startsWith('91') ? `+91 ${digits.slice(2)}` : `+${digits}`;
}

function viewOf(s: WaSession): WaStateView {
  return { status: s.status, qrDataUrl: s.qrDataUrl, phone: s.phone, lastError: s.lastError };
}

export const autoSendAllowed = () => process.env.WA_AUTO_SEND !== 'off';

export async function connectWhatsapp(db: Db, businessId: string): Promise<WaStateView> {
  const s = getSession(businessId);
  if (!autoSendAllowed()) return viewOf(s);
  if (s.status === 'connected' && s.sock) return viewOf(s);
  if (s.connecting) {
    await s.connecting;
    return viewOf(s);
  }

  if (s.reconnectTimer) {
    clearTimeout(s.reconnectTimer);
    s.reconnectTimer = null;
  }

  s.manualClose = false;
  s.lastError = null;
  s.status = 'connecting';

  s.connecting = (async () => {
    try {
      const { state, saveCreds } = await useDbAuthState(db, businessId);
      let version: [number, number, number] | undefined;
      try {
        version = (await fetchLatestBaileysVersion()).version;
      } catch { /* use Baileys bundled default version if version lookup fails */ }

      if (s.sock) {
        try { s.sock.end(undefined); } catch { /* ignore */ }
        s.sock = null;
      }

      const sock = makeWASocket({
        auth: state,
        ...(version ? { version } : {}),
        logger: SILENT_LOGGER as never,
        browser: Browsers.windows('Desktop'),
        markOnlineOnConnect: false,
        syncFullHistory: false,
      });
      s.sock = sock;

      sock.ev.on('creds.update', () => { void saveCreds(); });

      sock.ev.on('connection.update', async (update) => {
        if (s.sock !== sock) return;

        if (update.qr) {
          try {
            const png = await toBuffer({ bcid: 'qrcode', text: update.qr, scale: 5, padding: 6, backgroundcolor: 'FFFFFF' });
            s.qrDataUrl = `data:image/png;base64,${png.toString('base64')}`;
            s.status = 'qr';
          } catch {
            s.lastError = 'Could not render the WhatsApp QR code.';
          }
        }

        if (update.connection === 'open') {
          s.status = 'connected';
          s.qrDataUrl = null;
          s.lastError = null;
          s.phone = formatJidPhone(sock.user?.id);
        }

        if (update.connection === 'close') {
          s.sock = null;
          s.qrDataUrl = null;
          const code = (update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
          const loggedOut = code === DisconnectReason.loggedOut || code === 401;

          if (loggedOut || s.manualClose) {
            if (loggedOut) await clearSavedCreds(db, businessId);
            s.status = 'disconnected';
            s.phone = null;
            s.lastError = loggedOut && !s.manualClose ? 'WhatsApp was logged out from your phone. Scan the QR code again.' : null;
          } else {
            s.status = 'connecting';
            if ((await hasSavedCreds(db, businessId)) && !s.reconnectTimer) {
              s.reconnectTimer = setTimeout(() => {
                s.reconnectTimer = null;
                void connectWhatsapp(db, businessId);
              }, 3000);
            } else {
              s.status = 'disconnected';
            }
          }
        }
      });
    } catch {
      s.status = 'disconnected';
      s.lastError = 'Could not start the WhatsApp connection.';
    } finally {
      s.connecting = null;
    }
  })();

  await s.connecting;
  return viewOf(s);
}

export async function getWhatsappStatus(db: Db, businessId: string): Promise<WaStateView> {
  const s = getSession(businessId);
  if (!autoSendAllowed()) return viewOf(s);
  if (s.status === 'disconnected' && !s.manualClose && (await hasSavedCreds(db, businessId))) {
    void connectWhatsapp(db, businessId);
  }
  return viewOf(s);
}

export function isWhatsappConnected(db: Db, businessId: string): boolean {
  const s = getSession(businessId);
  if (!autoSendAllowed()) return false;
  if (s.status === 'disconnected' && !s.manualClose) {
    void hasSavedCreds(db, businessId).then((has) => {
      if (has && s.status === 'disconnected' && !s.manualClose) void connectWhatsapp(db, businessId);
    });
  }
  return s.status === 'connected' && s.sock !== null;
}

export async function disconnectWhatsapp(db: Db, businessId: string): Promise<WaStateView> {
  const s = getSession(businessId);
  s.manualClose = true;
  if (s.reconnectTimer) {
    clearTimeout(s.reconnectTimer);
    s.reconnectTimer = null;
  }
  const sock = s.sock;
  s.sock = null;
  if (sock) {
    try { await sock.logout(); } catch { /* ignore */ }
    try { sock.end(undefined); } catch { /* ignore */ }
  }
  await clearSavedCreds(db, businessId);
  s.status = 'disconnected';
  s.qrDataUrl = null;
  s.phone = null;
  s.lastError = null;
  return viewOf(s);
}

async function waitForConnection(s: WaSession, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (s.status === 'connected' && s.sock) return true;
    if (s.status === 'disconnected' || s.status === 'qr') return false;
    await new Promise((r) => setTimeout(r, 250));
  }
  return s.status === 'connected' && s.sock !== null;
}

function isLocalOrigin(origin: string) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function logoBufferOf(dataUrl: string | null): Buffer | null {
  if (!dataUrl) return null;
  const idx = dataUrl.indexOf(';base64,');
  if (idx === -1) return null;
  try {
    return Buffer.from(dataUrl.slice(idx + 8), 'base64');
  } catch {
    return null;
  }
}

export async function sendBillViaWhatsapp(
  db: Db,
  actor: Actor,
  invoiceId: string,
  phone: string,
  origin: string,
): Promise<{ sent: boolean; reason?: string }> {
  const number = waNumber(phone);
  if (!number) return { sent: false, reason: 'INVALID_PHONE' };
  if (!autoSendAllowed()) return { sent: false, reason: 'NOT_CONNECTED' };

  const s = getSession(actor.businessId);
  if (s.status === 'disconnected' && !s.manualClose && (await hasSavedCreds(db, actor.businessId))) {
    await connectWhatsapp(db, actor.businessId);
  }
  if (s.status === 'connecting') {
    await waitForConnection(s, 4000);
  }
  if (s.status !== 'connected' || !s.sock) {
    return { sent: false, reason: 'NOT_CONNECTED' };
  }

  const [info, doc] = await Promise.all([
    shareInvoice(db, actor, invoiceId),
    printableInvoice(db, actor.businessId, invoiceId),
  ]);
  if (!doc) return { sent: false, reason: 'NOT_FOUND' };

  const pdf = await invoicePdf(doc);
  const caption = shareText(info, origin, Boolean(info.groupUrl), !isLocalOrigin(origin));

  const jid = `${number}@s.whatsapp.net`;
  const fileName = `${doc.number.replace(/[^\w-]+/g, '-')}.pdf`;

  let result: { sent: boolean; reason?: string } = { sent: false, reason: 'SEND_FAILED' };
  const job = s.queue.then(async () => {
    const gap = Date.now() - s.lastSentAt;
    if (s.lastSentAt > 0 && gap < MIN_SEND_GAP_MS) {
      await new Promise((r) => setTimeout(r, MIN_SEND_GAP_MS - gap));
    }
    const sock = s.sock;
    if (!sock || s.status !== 'connected') {
      result = { sent: false, reason: 'NOT_CONNECTED' };
      return;
    }
    try {
      const logo = logoBufferOf(doc.shop.logo);
      if (logo) {
        await sock.sendMessage(jid, { image: logo, caption });
        await new Promise((r) => setTimeout(r, 800));
        await sock.sendMessage(jid, { document: pdf, mimetype: 'application/pdf', fileName });
      } else {
        await sock.sendMessage(jid, { document: pdf, mimetype: 'application/pdf', fileName, caption });
      }
      s.lastSentAt = Date.now();
      result = { sent: true };
    } catch {
      result = { sent: false, reason: 'SEND_FAILED' };
    }
  });
  s.queue = job.catch(() => {});
  await job;
  return result;
}
